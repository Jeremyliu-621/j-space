import React, { useEffect, useRef, useState } from 'react';

/**
 * Drop-in replacement for <img> that renders a silent looping <video> when the
 * src is an mp4/webm/mov. Lets us swap out heavy GIFs for hardware-decoded video
 * without touching layout or styling at the call site.
 *
 * Why: animated GIFs are CPU-decoded and 5-15× larger than equivalent H.264.
 * <video autoplay loop muted playsinline> is hardware-decoded and visually
 * identical for our purposes.
 */
type MediaProps = React.ImgHTMLAttributes<HTMLImageElement> & {
  /** Any extra props to spread only when rendering as <video>. */
  videoProps?: React.VideoHTMLAttributes<HTMLVideoElement>;
};

/** Resolves once the page's own load is finished, so videos never compete with it. */
function afterPageLoad(fn: () => void) {
  if (document.readyState === 'complete') {
    fn();
    return () => {};
  }
  window.addEventListener('load', fn, { once: true });
  return () => window.removeEventListener('load', fn);
}

/**
 * True once the element is within a screen of the viewport and the page has
 * loaded. `loading="lazy"` has no effect on <video>, and autoplay forces a full
 * download, so without this every video on the page downloads up front, even
 * ones in closed tabs.
 */
function useNearViewport(ref: React.RefObject<Element | null>) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    let io: IntersectionObserver | undefined;
    const cancel = afterPageLoad(() => {
      io = new IntersectionObserver(
        ([entry]) => entry.isIntersecting && setNear(true),
        { rootMargin: '100% 0px' },
      );
      io.observe(el);
    });
    return () => {
      cancel();
      io?.disconnect();
    };
  }, [ref, near]);
  return near;
}

function LazyVideo({ src, ...props }: React.VideoHTMLAttributes<HTMLVideoElement>) {
  const ref = useRef<HTMLVideoElement>(null);
  const near = useNearViewport(ref);
  return <video ref={ref} src={near ? src : undefined} {...props} />;
}

const VIDEO_RE = /\.(mp4|webm|mov)(\?|$)/i;

export default function Media({ src, alt, videoProps, loading, decoding, fetchPriority, ...rest }: MediaProps) {
  void loading; void decoding; void fetchPriority; // image-only, ignored on <video>
  if (typeof src === 'string' && VIDEO_RE.test(src)) {
    const { onLoad: _ignored, ...common } = rest as React.HTMLAttributes<HTMLElement> & { onLoad?: unknown };
    void _ignored;
    return (
      <LazyVideo
        src={src}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        aria-label={alt}
        disablePictureInPicture
        controlsList="nodownload nofullscreen noremoteplayback"
        {...(common as React.VideoHTMLAttributes<HTMLVideoElement>)}
        {...videoProps}
      />
    );
  }
  return <img src={src} alt={alt} loading={loading ?? 'lazy'} decoding={decoding ?? 'async'} {...rest} />;
}
