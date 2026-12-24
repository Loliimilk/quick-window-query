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

$engine = $engineType::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) { throw 'No Windows OCR language is installed.' }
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
        $result = Await-WinRT ($engine.RecognizeAsync($bitmap)) $resultType
        $lines = @($result.Lines | ForEach-Object { $_.Text })
        [Console]::WriteLine((ConvertTo-Json -Compress -InputObject @{lines = $lines}))
    } catch {
        [Console]::WriteLine((ConvertTo-Json -Compress -InputObject @{error = $_.Exception.Message}))
    } finally {
        if ($null -ne $bitmap) { $bitmap.Dispose() }
        if ($null -ne $writer) { $writer.Dispose() }
        if ($null -ne $stream) { $stream.Dispose() }
    }
}
