// Windows portable launcher swap. No shell, elevation or network access.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <bcrypt.h>
#include <wchar.h>

static BOOL verify(HANDLE file, const wchar_t *expected) {
    BCRYPT_ALG_HANDLE alg = NULL;
    BCRYPT_HASH_HANDLE hash = NULL;
    static BYTE block[65536];
    BYTE digest[32];
    wchar_t hex[65];
    BOOL ok = FALSE;
    if (BCryptOpenAlgorithmProvider(&alg, BCRYPT_SHA256_ALGORITHM, NULL, 0) < 0 ||
        BCryptCreateHash(alg, &hash, NULL, 0, NULL, 0, 0) < 0) goto done;
    for (;;) {
        DWORD count;
        if (!ReadFile(file, block, sizeof block, &count, NULL)) goto done;
        if (!count) break;
        if (BCryptHashData(hash, block, count, 0) < 0) goto done;
    }
    if (BCryptFinishHash(hash, digest, sizeof digest, 0) < 0) goto done;
    for (unsigned i = 0; i < sizeof digest; ++i)
        swprintf(hex + i * 2, 3, L"%02x", (unsigned)digest[i]);
    ok = wcscmp(hex, expected) == 0;
done:
    if (hash) BCryptDestroyHash(hash);
    if (alg) BCryptCloseAlgorithmProvider(alg, 0);
    return ok;
}

static BOOL launch(const wchar_t *path) {
    STARTUPINFOW si = {0};
    PROCESS_INFORMATION process;
    si.cb = sizeof si;
    if (!CreateProcessW(path, NULL, NULL, NULL, FALSE, 0, NULL, NULL, &si, &process))
        return FALSE;
    CloseHandle(process.hThread);
    // Detect a portable extraction failure or an immediate startup crash.
    DWORD code = 0;
    if (WaitForSingleObject(process.hProcess, 45000) == WAIT_OBJECT_0)
        GetExitCodeProcess(process.hProcess, &code);
    CloseHandle(process.hProcess);
    return code == 0;
}

int wmain(int argc, wchar_t **argv) {
    if (argc != 5 || wcslen(argv[4]) != 64) return 1;
    const wchar_t *target = argv[2], *staged = argv[3];
    static wchar_t actual[32768], backup[32768];
    DWORD length = ARRAYSIZE(actual);
    HANDLE launcher = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION,
                                  FALSE, wcstoul(argv[1], NULL, 10));
    if (!launcher || !QueryFullProcessImageNameW(launcher, 0, actual, &length) ||
        _wcsicmp(actual, target) != 0 || wcslen(staged) + 5 >= ARRAYSIZE(backup))
        return 2;
    swprintf(backup, ARRAYSIZE(backup), L"%ls.old", staged);
    if (GetFileAttributesW(backup) != INVALID_FILE_ATTRIBUTES) return 3;
    HANDLE file = CreateFileW(staged, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_DELETE,
        NULL, OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN | FILE_FLAG_OPEN_REPARSE_POINT, NULL);
    if (file == INVALID_HANDLE_VALUE || !verify(file, argv[4])) return 4;
    DWORD written;
    const BYTE ready = 1;
    if (!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), &ready, 1, &written, NULL) || written != 1)
        return 5;
    BOOL exited = WaitForSingleObject(launcher, 90000) == WAIT_OBJECT_0;
    CloseHandle(launcher);
    CloseHandle(file);
    BOOL swapped = FALSE;
    if (exited) {
        for (int i = 0; i < 30; ++i) {
            if (ReplaceFileW(target, staged, backup, 0, NULL, NULL)) { swapped = TRUE; break; }
            if (GetLastError() != ERROR_SHARING_VIOLATION) break;
            Sleep(200);
        }
    }
    if (swapped && launch(target)) {
        DeleteFileW(backup);
        return 0;
    }
    if (swapped || GetFileAttributesW(target) == INVALID_FILE_ATTRIBUTES)
        MoveFileExW(backup, target, MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH);
    DeleteFileW(staged);
    MessageBoxW(NULL, L"Не удалось обновить Katana Type. Закройте другие копии игры и проверьте права на папку.",
                L"Katana Type", MB_OK | MB_ICONWARNING);
    return 6;
}
