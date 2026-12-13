$ErrorActionPreference='Stop'
$audio=New-Item -Force -ItemType Directory ../ew-narration
$voice=New-Object -ComObject SAPI.SpVoice
$voice.Voice=$voice.GetVoices() | Where-Object {$_.GetDescription() -like '*Hanhan*'} | Select-Object -First 1
$voice.Rate=0
$rows=(Get-Content dist/client/catalog.js -Raw).Substring(14) | ConvertFrom-Json
foreach($row in $rows){
 if($row[0] -notmatch '^EW\d{3}$'){continue}
 $path=Join-Path $audio.FullName ($row[0]+'.wav')
 $stream=New-Object -ComObject SAPI.SpFileStream
 $stream.Open($path,3,$false)
 $voice.AudioOutputStream=$stream
 [void]$voice.Speak(($row[1]+'。'+$row[3]),0)
 $stream.Close()
}
Get-ChildItem ../ew-narration/*.wav | Measure-Object -Property Length -Sum
