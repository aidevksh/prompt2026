[CmdletBinding()]
param(
    [switch]$Initialize,
    [string]$SecretPath = (Join-Path $env:LOCALAPPDATA 'Majung\codex-menu-worker.token'),
    [string]$Python = 'python',
    [uri]$Url = 'https://majung-mobility-preview.onrender.com'
)

$ErrorActionPreference = 'Stop'

function Initialize-WorkerSecret([string]$Path) {
    if ([IO.File]::Exists($Path)) { return }
    $directory = [IO.Path]::GetDirectoryName($Path)
    [void][IO.Directory]::CreateDirectory($directory)
    $temporary = Join-Path $directory ([IO.Path]::GetRandomFileName())
    $bytes = New-Object byte[] 32
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $random.GetBytes($bytes)
        $token = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
        $secure = ConvertTo-SecureString $token -AsPlainText -Force
        try {
            $encrypted = ConvertFrom-SecureString $secure
            [IO.File]::WriteAllText($temporary, $encrypted, [Text.Encoding]::ASCII)
            try {
                [IO.File]::Move($temporary, $Path)
            } catch [IO.IOException] {
                # Another instance may have initialized this account at the same time.
                if (-not [IO.File]::Exists($Path)) { throw }
            }
        } finally {
            $secure.Dispose()
        }
    } finally {
        $random.Dispose()
        [Array]::Clear($bytes, 0, $bytes.Length)
        if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) }
    }
}

$exitCode = 0
try {
    if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
        throw 'This worker launcher requires Windows user data protection.'
    }
    $path = [IO.Path]::GetFullPath($SecretPath)
    if ($Initialize) { Initialize-WorkerSecret $path }
    if (-not [IO.File]::Exists($path)) {
        throw 'Worker token is missing. Run this script with -Initialize under the worker account first.'
    }

    try {
        $secure = ConvertTo-SecureString ([IO.File]::ReadAllText($path))
        try {
            $token = ([Net.NetworkCredential]::new('worker', $secure)).Password
        } finally {
            $secure.Dispose()
        }
    } catch {
        throw 'Could not read the protected worker token. Use the Windows account and PC that initialized it.'
    }
    if ($token -cnotmatch '^[A-Za-z0-9_-]{43}$') { throw 'The protected worker token has an invalid format.' }

    if ($Initialize) {
        $sha = [Security.Cryptography.SHA256]::Create()
        try {
            $digest = $sha.ComputeHash([Text.Encoding]::ASCII.GetBytes($token))
            [BitConverter]::ToString($digest).Replace('-', '').ToLowerInvariant()
        } finally {
            $sha.Dispose()
        }
    } else {
        if (-not $Url.IsAbsoluteUri -or $Url.Scheme -ne 'https' -or -not $Url.IsDefaultPort -or
            $Url.Host -notmatch '^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.onrender\.com$' -or
            $Url.UserInfo -or $Url.Query -or $Url.Fragment -or $Url.AbsolutePath -ne '/') {
            throw 'Use the HTTPS origin of your Render web service for -Url.'
        }
        $worker = Join-Path $PSScriptRoot 'codex_menu_worker.py'
        if (-not [IO.File]::Exists($worker)) { throw 'codex_menu_worker.py is missing from the script directory.' }
        $pythonExe = (Get-Command $Python -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
        $origin = $Url.GetLeftPart([UriPartial]::Authority)
        $previous = [Environment]::GetEnvironmentVariable('MAJUNG_CODEX_WORKER_TOKEN', 'Process')
        try {
            [Environment]::SetEnvironmentVariable('MAJUNG_CODEX_WORKER_TOKEN', $token, 'Process')
            & $pythonExe -B $worker --url $origin
            $exitCode = $LASTEXITCODE
        } finally {
            if ($null -eq $previous) {
                Remove-Item Env:MAJUNG_CODEX_WORKER_TOKEN -ErrorAction SilentlyContinue
            } else {
                [Environment]::SetEnvironmentVariable('MAJUNG_CODEX_WORKER_TOKEN', $previous, 'Process')
            }
        }
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    $exitCode = 1
} finally {
    $token = $null
}
exit $exitCode
