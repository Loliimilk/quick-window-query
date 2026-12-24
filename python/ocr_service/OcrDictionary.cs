using System;
using System.Runtime.InteropServices;
// Only the read-only methods from Windows spellcheck.h used to compare OCR candidates.
public sealed class OcrDictionary {
    [ComImport, Guid("8E018A9D-2415-4677-BF08-794EA61F94BB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISpellCheckerFactory {
        void get_SupportedLanguages(out IntPtr languages);
        bool IsSupported([MarshalAs(UnmanagedType.LPWStr)] string language);
        ISpellChecker CreateSpellChecker([MarshalAs(UnmanagedType.LPWStr)] string language);
    }
    [ComImport, Guid("B6FD0B71-E2BC-4653-8D05-F197E412770B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISpellChecker {
        void get_LanguageTag(out IntPtr language);
        IEnumSpellingError Check([MarshalAs(UnmanagedType.LPWStr)] string text);
    }
    [ComImport, Guid("803E3BD4-2828-4410-8290-418D1D73C762"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IEnumSpellingError {
        [return: MarshalAs(UnmanagedType.IUnknown)] object Next();
    }
    readonly ISpellChecker checker;
    public OcrDictionary(string language) {
        var type = Type.GetTypeFromCLSID(new Guid("7AB36653-1796-484B-BDFA-E74F1DB7C1DC"));
        var factory = (ISpellCheckerFactory)Activator.CreateInstance(type);
        try { checker = factory.CreateSpellChecker(language); }
        finally { Marshal.ReleaseComObject(factory); }
    }
    public string Match(string word) {
        var lower = word.ToLowerInvariant();
        if (IsCorrect(lower)) return "word";
        // Names can require an initial capital. Checking raw all-caps OCR
        // output would also accept unknown abbreviations.
        if (lower.Length > 1 && IsCorrect(char.ToUpperInvariant(lower[0]) + lower.Substring(1))) {
            return "name";
        }
        return null;
    }

    private bool IsCorrect(string word) {
        var errors = checker.Check(word);
        try {
            var error = errors.Next();
            if (error == null) return true;
            Marshal.ReleaseComObject(error);
            return false;
        } finally { Marshal.ReleaseComObject(errors); }
    }
}
