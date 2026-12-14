$ErrorActionPreference = "Stop"

[Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime] | Out-Null
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function AwaitOp($op, $resType) {
    $m = $asTaskGeneric.MakeGenericMethod($resType)
    $t = $m.Invoke($null, @($op))
    $t.Wait()
    return $t.Result
}

$synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$voices = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices

# Emit readiness + enumerated voices on line 1
$voiceList = @($voices | ForEach-Object {
    @{
        displayName = $_.DisplayName
        language = $_.Language
        gender = $_.Gender.ToString()
        id = $_.Id
    }
})
Write-Output (@{ ready = $true; voices = $voiceList } | ConvertTo-Json -Compress -Depth 4)
[Console]::Out.Flush()

while (($line = [Console]::In.ReadLine()) -ne $null) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try {
        $req = $line | ConvertFrom-Json
        $targetId = [string]$req.voiceId
        $targetName = [string]$req.voiceName
        $ssmlPath = [string]$req.ssmlPath
        $wavPath = [string]$req.wavPath

        $chosen = $voices | Where-Object { $_.Id -eq $targetId } | Select-Object -First 1
        if (-not $chosen -and $targetName) {
            $chosen = $voices | Where-Object { $_.DisplayName -eq $targetName } | Select-Object -First 1
        }
        if ($chosen) {
            $synth.Voice = $chosen
        }

        $ssml = [System.IO.File]::ReadAllText($ssmlPath, [System.Text.Encoding]::UTF8)
        $stream = AwaitOp ($synth.SynthesizeSsmlToStreamAsync($ssml)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
        $reader = New-Object Windows.Storage.Streams.DataReader($stream)
        $loaded = AwaitOp ($reader.LoadAsync([uint32]$stream.Size)) ([uint32])
        $bytes = New-Object byte[] $loaded
        $reader.ReadBytes($bytes)
        [System.IO.File]::WriteAllBytes($wavPath, $bytes)
        $reader.Dispose()
        $stream.Dispose()

        $resp = @{
            ok = $true
            voiceName = $synth.Voice.DisplayName
            voiceId = $synth.Voice.Id
        } | ConvertTo-Json -Compress
        Write-Output $resp
        [Console]::Out.Flush()
    } catch {
        $errResp = @{
            ok = $false
            error = $_.Exception.Message
        } | ConvertTo-Json -Compress
        Write-Output $errResp
        [Console]::Out.Flush()
    }
}

$synth.Dispose()
