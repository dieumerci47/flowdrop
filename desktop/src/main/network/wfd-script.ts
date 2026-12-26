// Processus compagnon PowerShell 5.1 (Windows 10/11) : publie un réseau Wi-Fi Direct « mode compatible »
// (Windows.Devices.WiFiDirect.WiFiDirectAdvertisementPublisher, propriétaire de groupe autonome + paramètres hérités).
// Les téléphones et les autres PC le voient comme un Wi-Fi normal (WPA2). Aucun accès Internet nécessaire.
//
// Dialogue en JSON, une ligne par message.
//   entrée (stdin) : {"cmd":"start","ssid":"…","pass":"…"}  {"cmd":"stop"}  {"cmd":"quit"}
//   sortie (stdout) : {"ev":"ready"}  {"ev":"unsupported","why":"winrt|no-wifi"}  {"ev":"started"}
//                     {"ev":"aborted","error":"…"}  {"ev":"stopped"}
// Le mot de passe passe par stdin (jamais sur la ligne de commande). Si stdin se ferme (l'appli est partie),
// le script arrête le réseau et se termine. Le fichier ne contient que de l'ASCII (PowerShell 5.1 lit en ANSI).
export const WFD_SCRIPT = String.raw`$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$enc = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = $enc
function Emit($o) { [Console]::Out.WriteLine((ConvertTo-Json $o -Compress)); [Console]::Out.Flush() }
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Devices.WiFiDirect.WiFiDirectAdvertisementPublisher, Windows.Devices.WiFiDirect, ContentType = WindowsRuntime]
  $null = [Windows.Security.Credentials.PasswordCredential, Windows.Security.Credentials, ContentType = WindowsRuntime]
} catch { Emit @{ ev = 'unsupported'; why = 'winrt'; detail = "$($_.Exception.Message)" }; exit 0 }
$wifi = $true
try { $wifi = @([System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object { $_.NetworkInterfaceType -eq 'Wireless80211' }).Count -gt 0 } catch { $wifi = $true }
if (-not $wifi) { Emit @{ ev = 'unsupported'; why = 'no-wifi' }; exit 0 }
Emit @{ ev = 'ready' }

$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $enc)
$readTask = $stdin.ReadLineAsync()
$pub = $null
$last = ''
function Drop-Pub {
  if ($script:pub) { try { $script:pub.Stop() } catch {} ; $script:pub = $null }
}
:main while ($true) {
  if ($readTask.IsCompleted) {
    $line = $readTask.Result
    if ($null -eq $line) { break main }
    $readTask = $stdin.ReadLineAsync()
    $cmd = $null
    try { $cmd = ConvertFrom-Json $line } catch { }
    if ($cmd) {
      switch ($cmd.cmd) {
        'start' {
          Drop-Pub
          $last = ''
          try {
            $p = New-Object Windows.Devices.WiFiDirect.WiFiDirectAdvertisementPublisher
            $p.Advertisement.IsAutonomousGroupOwnerEnabled = $true
            $ls = $p.Advertisement.LegacySettings
            $ls.IsEnabled = $true
            $ls.Ssid = [string]$cmd.ssid
            $c = New-Object Windows.Security.Credentials.PasswordCredential
            $c.Password = [string]$cmd.pass
            $ls.Passphrase = $c
            $script:pub = $p
            $p.Start()
          } catch {
            Emit @{ ev = 'unsupported'; why = 'start'; detail = "$($_.Exception.Message)" }
            Drop-Pub
          }
        }
        'stop' {
          Drop-Pub
          Emit @{ ev = 'stopped' }
        }
        'quit' { break main }
      }
    }
  }
  if ($pub) {
    $s = "$($pub.Status)"
    if ($s -ne $last) {
      $last = $s
      if ($s -eq 'Started') { Emit @{ ev = 'started' } }
      elseif ($s -eq 'Aborted') { Drop-Pub; Emit @{ ev = 'aborted'; error = 'Aborted' } }
    }
  }
  Start-Sleep -Milliseconds 250
}
Drop-Pub
`;
