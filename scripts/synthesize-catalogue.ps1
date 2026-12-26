param([Parameter(Mandatory=$true)][string]$Manifest)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$items = Get-Content -LiteralPath $Manifest -Raw -Encoding UTF8 | ConvertFrom-Json
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $voice.Rate = -1
    foreach ($item in $items) {
        if (Test-Path -LiteralPath $item.path) { continue }
        $voice.SetOutputToWaveFile($item.path)
        $voice.Speak($item.text)
        $voice.SetOutputToNull()
    }
} finally { $voice.Dispose() }
