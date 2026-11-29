import { useEffect, useRef, useState } from "react";

/**
 * Khung hình đầu của video làm ảnh xem trước cho ô trong lưới file, nhưng CHỈ tải khi ô sắp hiện trên màn hình, và rời màn
 * (ô bị bỏ) là dừng tải ngay. Video trong kho có khi vài trăm MB: để mọi ô cùng tải thì trình duyệt dùng hết 6 kết nối được
 * phép tới dashboard, các yêu cầu khác (quay lại màn trước, tải trang sau) phải xếp hàng chờ rất lâu.
 */
export function LazyVideoThumbnail({ url, onError }: { url: string; onError: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setVisible(true), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  // Ô bị bỏ (rời màn, đổi tab, cuộn danh sách mới): gỡ nguồn để trình duyệt hủy yêu cầu đang tải dở
  useEffect(
    () => () => {
      const el = ref.current;
      if (!el) return;
      el.removeAttribute("src");
      el.load();
    },
    [],
  );

  return (
    <video
      ref={ref}
      src={visible ? `${url}#t=0.5` : undefined}
      preload="metadata"
      muted
      playsInline
      onError={visible ? onError : undefined}
      className="h-full w-full object-cover"
    />
  );
}
