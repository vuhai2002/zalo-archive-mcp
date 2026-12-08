# Chạy một file .vbs bằng Explorer ĐANG CHẠY SẴN của Windows (shell của màn hình nền), không phải bằng tiến trình gọi script
# này. Tiến trình sinh ra là con của Explorer nên sống tiếp khi cửa sổ lệnh / ứng dụng đã gọi lệnh bị đóng.
# Lưu ý: `New-Object -ComObject Shell.Application` chạy NGAY TRONG tiến trình gọi, tiến trình con vẫn thuộc về nó - phải đi qua
# cửa sổ màn hình nền (ShellWindows.FindWindowSW, SWC_DESKTOP = 8) mới tới được Explorer thật.
# File cần chạy + thư mục làm việc lấy từ biến môi trường ZAM_LAUNCH_FILE, ZAM_LAUNCH_DIR (không ghép vào câu lệnh).
$ErrorActionPreference = 'Stop'
$shellWindows = [Activator]::CreateInstance([Type]::GetTypeFromCLSID([Guid]'9BA05972-F6A8-11CF-A442-00A0C90A8F39'))
$hwnd = 0
$desktop = $shellWindows.FindWindowSW(0, $null, 8, [ref]$hwnd, 1)
if ($null -eq $desktop) {
  [Console]::Error.WriteLine('no-desktop-shell')
  exit 2
}
$desktop.Document.Application.ShellExecute('wscript.exe', '//nologo "' + $env:ZAM_LAUNCH_FILE + '"', $env:ZAM_LAUNCH_DIR, 'open', 0)
