$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[System.Windows.Forms.Application]::EnableVisualStyles()
$owner = [System.Windows.Forms.Form]::new()
$owner.ShowInTaskbar = $false
$owner.TopMost = $true
$owner.Opacity = 0
$owner.Show()
try {
  $paths = @()
  if ($env:REELROOM_PICK -eq 'folder') {
    $picker = [System.Windows.Forms.FolderBrowserDialog]::new()
    $picker.Description = 'Choose one media folder. ReelRoom will include videos in all subfolders.'
    $picker.ShowNewFolderButton = $false
    if ($picker.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { $paths = @($picker.SelectedPath) }
  } else {
    $picker = [System.Windows.Forms.OpenFileDialog]::new()
    $picker.Title = 'Select movies, TV episodes or home videos'
    $picker.Filter = 'Videos|*.mp4;*.m4v;*.webm;*.mkv;*.mov;*.avi;*.ogv;*.mpeg;*.mpg;*.m2ts;*.wmv;*.flv;*.3gp'
    $picker.Multiselect = $true
    $picker.CheckFileExists = $true
    $picker.DereferenceLinks = $false
    if ($picker.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { $paths = @($picker.FileNames) }
  }
  ConvertTo-Json -Compress -InputObject $paths
} finally {
  if ($picker) { $picker.Dispose() }
  $owner.Close()
  $owner.Dispose()
}
