import { useState } from "react";

export function BrandImage({
  src,
  alt,
  className,
  fallbackClassName,
  fallbackText = "CNTXT"
}: {
  src: string | null;
  alt: string;
  className?: string;
  fallbackClassName?: string;
  fallbackText?: string;
}) {
  const [failedSource, setFailedSource] = useState<string | null>(null);

  if (!src || failedSource === src) {
    return (
      <strong className={fallbackClassName} aria-label={alt || undefined}>
        {fallbackText}
      </strong>
    );
  }

  return <img className={className} src={src} alt={alt} onError={() => setFailedSource(src)} />;
}
