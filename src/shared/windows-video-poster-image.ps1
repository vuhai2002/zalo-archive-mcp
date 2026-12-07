# Lấy ảnh thu nhỏ của một file video bằng chính bộ tạo thumbnail của Windows (cái Explorer dùng) rồi ghi ra file JPEG. Đường dẫn
# video và file ảnh ra lấy từ biến môi trường ZAM_VIDEO_PATH, ZAM_POSTER_OUT (không ghép vào câu lệnh). Ảnh giữ đúng tỉ lệ của
# video, cạnh dài tối đa ZAM_POSTER_MAX điểm ảnh. Thành công thì in "rộng x cao"; hỏng thì thoát với mã lỗi.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class ZamVideoPoster {
  [StructLayout(LayoutKind.Sequential)]
  private struct SIZE { public int cx; public int cy; }

  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IShellItemImageFactory {
    [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm);
  }

  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  private static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory item);

  [DllImport("gdi32.dll")]
  public static extern bool DeleteObject(IntPtr handle);

  // SIIGBF_THUMBNAILONLY (0x08): chỉ lấy ảnh thu nhỏ thật của nội dung, không lấy icon loại file thay thế
  public static IntPtr Thumbnail(string path, int maxSide) {
    IShellItemImageFactory factory;
    SHCreateItemFromParsingName(path, IntPtr.Zero, new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), out factory);
    SIZE size; size.cx = maxSide; size.cy = maxSide;
    IntPtr bitmap;
    int hr = factory.GetImage(size, 0x08, out bitmap);
    if (hr != 0) throw new Exception("GetImage 0x" + hr.ToString("x8"));
    return bitmap;
  }
}
'@
$handle = [ZamVideoPoster]::Thumbnail($env:ZAM_VIDEO_PATH, [int]$env:ZAM_POSTER_MAX)
try {
  $image = [System.Drawing.Image]::FromHbitmap($handle)
  try {
    $image.Save($env:ZAM_POSTER_OUT, [System.Drawing.Imaging.ImageFormat]::Jpeg)
    "$($image.Width)x$($image.Height)"
  } finally {
    $image.Dispose()
  }
} finally {
  [void][ZamVideoPoster]::DeleteObject($handle)
}
