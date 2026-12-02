# Создаёт задачу в Планировщике Windows: обновлять цены с proftorg.kz каждые N часов.
# Удалить задачу: Unregister-ScheduledTask -TaskName 'PromTech - обновление цен' -Confirm:$false
param([int]$EveryHours = 3)
$name = 'PromTech - обновление цен'
$script = Join-Path $PSScriptRoot 'update.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddHours(1) -RepetitionInterval (New-TimeSpan -Hours $EveryHours) -RepetitionDuration (New-TimeSpan -Days 3650)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Description 'Забирает цены, наличие, фото и описания с proftorg.kz, добавляет наценку и пересобирает сайт PromTech' -Force | Out-Null
Write-Host "Готово: задача «$name» будет запускаться каждые $EveryHours ч."
