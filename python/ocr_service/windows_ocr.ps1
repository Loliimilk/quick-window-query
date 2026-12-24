$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$engineType = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$decoderType = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType=WindowsRuntime]
$bitmapType = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType=WindowsRuntime]
$resultType = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType=WindowsRuntime]
$streamType = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Foundation, ContentType=WindowsRuntime]
$writerType = [Windows.Storage.Streams.DataWriter, Windows.Foundation, ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and
    $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1

function Await-WinRT($operation, [Type]$result) {
    $task = $asTask.MakeGenericMethod($result).Invoke($null, @($operation))
    $task.GetAwaiter().GetResult()
}

function Get-Engine($prefix) {
    foreach ($language in $engineType::AvailableRecognizerLanguages) {
        if ($language.LanguageTag -match "^$prefix(-|$)") {
            $reader = $engineType::TryCreateFromLanguage($language)
            if ($reader) { return $reader }
        }
    }
}

$engine = $engineType::TryCreateFromUserProfileLanguages()
$alternate = $null
# Keep other profile languages and single-language installations on their native engine.
if (!$engine -or $engine.RecognizerLanguage.LanguageTag -match '^(en|ru)(-|$)') {
    $en = Get-Engine 'en'
    $ru = Get-Engine 'ru'
    if ($en) {
        $engine = $en
        $alternate = $ru
    } elseif ($ru) {
        $engine = $ru
    }
}
if (!$engine) { throw 'No Windows OCR language is installed.' }
if ($alternate) {
    try {
        Add-Type -Path (Join-Path $PSScriptRoot 'OcrDictionary.cs')
        $enDictionary = [OcrDictionary]::new($engine.RecognizerLanguage.LanguageTag)
        $ruDictionary = [OcrDictionary]::new('ru-RU')
    } catch {
        # OCR language packs and Windows spelling dictionaries are installed separately.
        $enDictionary = $ruDictionary = $null
    }
}

function Get-Rows($result) {
    foreach ($row in $result.Lines) {
        $words = foreach ($word in $row.Words) {
            $box = $word.BoundingRect
            @{text=$word.Text; x=$box.X; y=$box.Y; w=$box.Width; h=$box.Height}
        }
        if ($words) { ,@($words) }
    }
}

function Mark-KnownWords($rows, $dictionary, $shared) {
    if (!$dictionary) { return }
    $checked = @{}
    foreach ($row in $rows) {
        foreach ($word in $row) {
            if (!$shared.Contains($word.text) -and $word.text -match '^\p{P}*(\p{L}{2,})\p{P}*$') {
                $token = $Matches[1]
                if (!$checked.ContainsKey($token)) {
                    try { $checked[$token] = $dictionary.Match($token) } catch { return }
                }
                $word.known = $checked[$token] -eq 'word'
                if ($checked[$token] -eq 'name') { $word.name = $true }
            }
        }
    }
}

function Read-Bitmap($bitmap) {
    $primary = $engine.RecognizeAsync($bitmap)
    if ($alternate) { $secondary = $alternate.RecognizeAsync($bitmap) }
    $first = Await-WinRT $primary $resultType
    if ($alternate) {
        $second = Await-WinRT $secondary $resultType
        $left = @(Get-Rows $first)
        $right = @(Get-Rows $second)
        $shared = [Collections.Generic.HashSet[string]]::new()
        foreach ($row in $left) { foreach ($word in $row) { $null = $shared.Add($word.text) } }
        $shared.IntersectWith([string[]]@($right | ForEach-Object { $_.text }))
        Mark-KnownWords $left $enDictionary $shared
        Mark-KnownWords $right $ruDictionary $shared
        return @{en=$left; ru=$right}
    }
    return @{lines = @($first.Lines | ForEach-Object { $_.Text })}
}

[Console]::WriteLine('ready')

while ($null -ne ($line = [Console]::ReadLine())) {
    $stream = $null
    $writer = $null
    $bitmap = $null
    try {
        $stream = $streamType::new()
        $writer = $writerType::new($stream)
        $writer.WriteBytes([Convert]::FromBase64String($line))
        $null = Await-WinRT ($writer.StoreAsync()) ([uint32])
        $null = $writer.DetachStream()
        $stream.Seek(0)
        $decoder = Await-WinRT ($decoderType::CreateAsync($stream)) $decoderType
        $bitmap = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) $bitmapType
        $result = Read-Bitmap $bitmap
        [Console]::WriteLine((ConvertTo-Json -Compress -Depth 5 -InputObject $result))
    } catch {
        [Console]::WriteLine((ConvertTo-Json -Compress -InputObject @{error = $_.Exception.Message}))
    } finally {
        if ($null -ne $bitmap) { $bitmap.Dispose() }
        if ($null -ne $writer) { $writer.Dispose() }
        if ($null -ne $stream) { $stream.Dispose() }
    }
}
