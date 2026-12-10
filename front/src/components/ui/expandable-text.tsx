import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { t } from '@lingui/core/macro';
import { Text } from '@filigran/design-system';
import { cn } from '../../utils';

interface ExpandableTextProps {
  text: string,
  className?: string,
  lineClamp?: number,
}

export const ExpandableText = ({ text, className: classNameProp, lineClamp: lineClampProp }: ExpandableTextProps) => {
  const className = classNameProp ?? '';
  const lineClamp = lineClampProp ?? 2;
  const [isExpanded, setIsExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const textRef = useRef<HTMLDivElement>(null);
  const textId = useId();
  const clampStyle: CSSProperties & { '--line-clamp': number } = { '--line-clamp': lineClamp };

  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) {
      return;
    }

    const checkOverflow = () => {
      if (!isExpanded) {
        const isTruncated = el.scrollHeight > el.clientHeight;
        setCanExpand(isTruncated);
      }
    };

    checkOverflow();
    const observer = new ResizeObserver(checkOverflow);
    observer.observe(el);

    return () => observer.disconnect();
  }, [text, isExpanded]);

  return (
    <div className="w-full">
      <Text
        as="div"
        variant="content-base"
        id={textId}
        ref={textRef}
        className={cn('whitespace-pre-wrap break-words', isExpanded ? 'line-clamp-none' : 'line-clamp-(--line-clamp)', className)}
        style={isExpanded ? undefined : clampStyle}
      >
        {text}
      </Text>
      {canExpand && (
        <div className="flex justify-end mt-1">
          <Text
            as="button"
            variant="content-compact"
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            aria-expanded={isExpanded}
            aria-controls={textId}
            className="text-default-primary hover:underline"
          >
            {isExpanded ? t`Read less` : t`Read more`}
          </Text>
        </div>
      )}
    </div>
  );
};
