/*
 * Vendored from @filigran/icon 0.24.3 (Apache-2.0, Copyright Filigran SAS):
 * https://github.com/FiligranHQ/filigran-ui, packages/filigran-icon/src (one component per glyph) at bef2890.
 * A stopgap kept until the Filigran Design System Icon replaces it.
 */
import type { SVGProps } from 'react';

interface SVGRProps {
  title?: string,
  titleId?: string,
  className?: string,
}

const SvgClose = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 14 14"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <mask
      id="close_svg__a"
      width={24}
      height={24}
      x={-5}
      y={-5}
      maskUnits="userSpaceOnUse"
      style={{
        maskType: 'alpha',
      }}
    >
      <path fill="currentColor" d="M-5-5h24v24H-5z" />
    </mask>
    <g mask="url(#close_svg__a)">
      <path
        fill="currentColor"
        d="M1.4 14 0 12.6 5.6 7 0 1.4 1.4 0 7 5.6 12.6 0 14 1.4 8.4 7l5.6 5.6-1.4 1.4L7 8.4z"
      />
    </g>
  </svg>
);

const SvgArrowNext = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 11 14"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <mask
      id="arrow_next_svg__a"
      width={24}
      height={25}
      x={-8}
      y={-5}
      maskUnits="userSpaceOnUse"
      style={{
        maskType: 'alpha',
      }}
    >
      <path fill="currentColor" d="M-8-5h24v24H-8z" />
    </mask>
    <g mask="url(#arrow_next_svg__a)">
      <path fill="currentColor" d="M0 14V0l11 7z" />
    </g>
  </svg>
);

const SvgArrowPrevious = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 11 14"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <mask
      id="arrow_previous_svg__a"
      width={24}
      height={25}
      x={-5}
      y={-5}
      maskUnits="userSpaceOnUse"
      style={{
        maskType: 'alpha',
      }}
    >
      <path fill="currentColor" d="M19 19H-5V-5h24z" />
    </mask>
    <g mask="url(#arrow_previous_svg__a)">
      <path fill="currentColor" d="M11 0v14L0 7z" />
    </g>
  </svg>
);

const SvgDragIndicator = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 10 16"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <mask
      id="drag_indicator_svg__a"
      width={24}
      height={24}
      x={-7}
      y={-4}
      maskUnits="userSpaceOnUse"
      style={{
        maskType: 'alpha',
      }}
    >
      <path fill="currentColor" d="M-7-4h24v24H-7z" />
    </mask>
    <g mask="url(#drag_indicator_svg__a)">
      <path
        fill="currentColor"
        d="M2 16q-.824 0-1.412-.588A1.93 1.93 0 0 1 0 14q0-.825.588-1.412A1.93 1.93 0 0 1 2 12q.824 0 1.413.588Q4 13.175 4 14t-.587 1.412A1.93 1.93 0 0 1 2 16m6 0q-.824 0-1.412-.588A1.93 1.93 0 0 1 6 14q0-.825.588-1.412A1.93 1.93 0 0 1 8 12q.825 0 1.412.588Q10 13.175 10 14t-.588 1.412A1.93 1.93 0 0 1 8 16m-6-6q-.824 0-1.412-.588A1.93 1.93 0 0 1 0 8q0-.824.588-1.412A1.93 1.93 0 0 1 2 6q.824 0 1.413.588Q4 7.175 4 8t-.587 1.412A1.93 1.93 0 0 1 2 10m6 0q-.824 0-1.412-.588A1.93 1.93 0 0 1 6 8q0-.824.588-1.412A1.93 1.93 0 0 1 8 6q.825 0 1.412.588Q10 7.175 10 8t-.588 1.412A1.93 1.93 0 0 1 8 10M2 4q-.824 0-1.412-.587A1.93 1.93 0 0 1 0 2Q0 1.176.588.588A1.93 1.93 0 0 1 2 0q.824 0 1.413.588Q4 1.175 4 2q0 .824-.587 1.413A1.93 1.93 0 0 1 2 4m6 0q-.824 0-1.412-.587A1.93 1.93 0 0 1 6 2q0-.824.588-1.412A1.93 1.93 0 0 1 8 0q.825 0 1.412.588Q10 1.175 10 2q0 .824-.588 1.413A1.93 1.93 0 0 1 8 4"
      />
    </g>
  </svg>
);

const SvgKeyboardArrowDown = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 12 8"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <mask
      id="keyboard_arrow_down_svg__a"
      width={24}
      height={24}
      x={-6}
      y={-8}
      maskUnits="userSpaceOnUse"
      style={{
        maskType: 'alpha',
      }}
    >
      <path fill="currentColor" d="M-6-8h24v24H-6z" />
    </mask>
    <g mask="url(#keyboard_arrow_down_svg__a)">
      <path fill="currentColor" d="m6 7.4-6-6L1.4 0 6 4.6 10.6 0 12 1.4z" />
    </g>
  </svg>
);

const SvgKeyboardArrowUp = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 12 8"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <mask
      id="keyboard_arrow_up_svg__a"
      width={24}
      height={24}
      x={-6}
      y={-8}
      maskUnits="userSpaceOnUse"
      style={{
        maskType: 'alpha',
      }}
    >
      <path fill="currentColor" d="M-6-8h24v24H-6z" />
    </mask>
    <g mask="url(#keyboard_arrow_up_svg__a)">
      <path fill="currentColor" d="M6 2.8 1.4 7.4 0 6l6-6 6 6-1.4 1.4z" />
    </g>
  </svg>
);

const SvgMoreVert = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 3 15"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <mask
      id="more_vert_svg__a"
      width={25}
      height={25}
      x={-11}
      y={-5}
      maskUnits="userSpaceOnUse"
      style={{
        maskType: 'alpha',
      }}
    >
      <path fill="currentColor" d="M-10.5-4.731h24v24h-24z" />
    </mask>
    <g mask="url(#more_vert_svg__a)">
      <path
        fill="currentColor"
        d="M1.5 14.539q-.62 0-1.06-.441a1.44 1.44 0 0 1-.44-1.06q0-.618.44-1.059.442-.44 1.06-.44.62 0 1.06.44t.44 1.06q0 .618-.44 1.059t-1.06.44m0-5.77q-.62 0-1.06-.44A1.44 1.44 0 0 1 0 7.268q0-.618.44-1.059.442-.44 1.06-.44.62 0 1.06.44T3 7.27q0 .618-.44 1.059t-1.06.44M1.5 3Q.88 3 .44 2.56A1.45 1.45 0 0 1 0 1.5Q0 .88.44.44.883 0 1.5 0q.62 0 1.06.44Q3 .883 3 1.5q0 .62-.44 1.06T1.5 3"
      />
    </g>
  </svg>
);

const SvgTableTune = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <path
      fill="currentColor"
      fillRule="evenodd"
      d="M8.177 7.008v1.657h1.657V7.008zm3.314 0v3.314H6.52V8.665H4.492V7.008H6.52V5.35h4.971zm8.017 0h-6.966v1.657h6.966zm0 9.984H17.48v1.657H12.51v-4.971h4.971v1.657h2.028zm-3.685-1.657h-1.657v1.657h1.657zm-11.33 1.657h6.965v-1.657H4.492z"
      clipRule="evenodd"
    />
  </svg>
);

const SvgVisibilityOff = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 22 20"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <mask
      id="visibility_off_svg__a"
      width={24}
      height={25}
      x={-1}
      y={-3}
      maskUnits="userSpaceOnUse"
      style={{
        maskType: 'alpha',
      }}
    >
      <path fill="currentColor" d="M-1-2.8h24v24H-1z" />
    </mask>
    <g mask="url(#visibility_off_svg__a)">
      <path
        fill="currentColor"
        d="m15.1 10.5-1.45-1.45q.225-1.175-.675-2.2t-2.325-.8L9.2 4.6q.424-.2.863-.3A4.2 4.2 0 0 1 11 4.2q1.875 0 3.188 1.313Q15.5 6.825 15.5 8.7q0 .5-.1.938t-.3.862m3.2 3.15-1.45-1.4a11 11 0 0 0 1.688-1.588A9 9 0 0 0 19.8 8.7q-1.25-2.524-3.588-4.012T11 3.2q-.725 0-1.425.1a10 10 0 0 0-1.375.3L6.65 2.05A11.1 11.1 0 0 1 11 1.2q3.775 0 6.725 2.088Q20.675 5.374 22 8.7a11.7 11.7 0 0 1-1.512 2.738A11 11 0 0 1 18.3 13.65m.5 6.15-4.2-4.15q-.874.274-1.762.412T11 16.2q-3.775 0-6.725-2.087T0 8.7q.525-1.325 1.325-2.462A11.5 11.5 0 0 1 3.15 4.2L.4 1.4 1.8 0l18.4 18.4zM4.55 5.6q-.725.65-1.325 1.425A9 9 0 0 0 2.2 8.7q1.25 2.524 3.587 4.013Q8.125 14.2 11 14.2q.5 0 .975-.062.475-.063.975-.138l-.9-.95q-.274.075-.525.112A3.5 3.5 0 0 1 11 13.2q-1.875 0-3.187-1.312Q6.5 10.574 6.5 8.7q0-.274.037-.525.038-.25.113-.525z"
      />
    </g>
  </svg>
);

const SvgCheck = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 17 13"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <mask
      id="check_svg__a"
      width={27}
      height={26}
      x={-5}
      y={-7}
      maskUnits="userSpaceOnUse"
      style={{
        maskType: 'alpha',
      }}
    >
      <path fill="currentColor" d="M-4.015-6.232h25.031v25.031H-4.015z" />
    </mask>
    <g mask="url(#check_svg__a)">
      <path
        fill="currentColor"
        d="M5.945 12.541 0 6.597 1.486 5.11 5.945 9.57 15.514 0 17 1.486z"
      />
    </g>
  </svg>
);

const SvgChevron = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 13 22"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <path
      stroke="currentColor"
      strokeWidth={3}
      d="m1.525 1.068 10.407 10.407M1.068 20.155 11.475 9.749"
    />
  </svg>
);

const SvgCircle = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 20 20"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <mask
      id="circle_svg__a"
      width={24}
      height={24}
      x={-2}
      y={-2}
      maskUnits="userSpaceOnUse"
      style={{
        maskType: 'alpha',
      }}
    >
      <path fill="currentColor" d="M-2-2h24v24H-2z" />
    </mask>
    <g mask="url(#circle_svg__a)">
      <path
        fill="currentColor"
        d="M10 20a9.7 9.7 0 0 1-3.9-.788 10.1 10.1 0 0 1-3.175-2.137Q1.575 15.725.788 13.9A9.7 9.7 0 0 1 0 10q0-2.074.788-3.9a10.1 10.1 0 0 1 2.137-3.175Q4.275 1.575 6.1.788A9.7 9.7 0 0 1 10 0q2.075 0 3.9.788a10.1 10.1 0 0 1 3.175 2.137q1.35 1.35 2.137 3.175A9.7 9.7 0 0 1 20 10a9.7 9.7 0 0 1-.788 3.9 10.1 10.1 0 0 1-2.137 3.175q-1.35 1.35-3.175 2.137A9.7 9.7 0 0 1 10 20m0-2q3.35 0 5.675-2.325T18 10t-2.325-5.675T10 2 4.325 4.325 2 10t2.325 5.675T10 18"
      />
    </g>
  </svg>
);

const SvgCheckBold = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 18 14"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <mask
      id="check_bold_svg__a"
      width={26}
      height={25}
      x={-4}
      y={-6}
      maskUnits="userSpaceOnUse"
      style={{
        maskType: 'alpha',
      }}
    >
      <path fill="currentColor" d="M-3.067-5.179h24.134v24.134H-3.067z" />
    </mask>
    <g mask="url(#check_bold_svg__a)">
      <path
        fill="currentColor"
        d="M6.536 13.726 0 7.19l2.263-2.263 4.273 4.274L15.737 0 18 2.263z"
      />
    </g>
  </svg>
);

const SvgCheckIndeterminateSmallBold = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 12 2"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <mask
      id="check_indeterminate_small_bold_svg__a"
      width={24}
      height={24}
      x={-6}
      y={-11}
      maskUnits="userSpaceOnUse"
      style={{
        maskType: 'alpha',
      }}
    >
      <path fill="currentColor" d="M-6-11h24v24H-6z" />
    </mask>
    <g mask="url(#check_indeterminate_small_bold_svg__a)">
      <path fill="currentColor" d="M0 2V0h12v2z" />
    </g>
  </svg>
);

const SvgArrowDropDown = ({
  title,
  titleId,
  ...props
}: SVGProps<SVGSVGElement> & SVGRProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    role="img"
    aria-labelledby={titleId}
    {...props}
  >
    {title ? <title id={titleId}>{title}</title> : null}
    <path
      fill="currentColor"
      d="M11.475 14.125 7.85 10.5a.47.47 0 0 1-.15-.35q0-.2.137-.35.138-.15.363-.15h7.6q.224 0 .363.15.137.15.137.35 0 .05-.15.35l-3.625 3.625a.8.8 0 0 1-.25.175.7.7 0 0 1-.275.05.7.7 0 0 1-.275-.05.8.8 0 0 1-.25-.175"
    />
  </svg>
);

export {
  SvgClose as CloseIcon,
  SvgArrowNext as ArrowNextIcon,
  SvgArrowPrevious as ArrowPreviousIcon,
  SvgDragIndicator as DragIndicatorIcon,
  SvgKeyboardArrowDown as KeyboardArrowDownIcon,
  SvgKeyboardArrowUp as KeyboardArrowUpIcon,
  SvgMoreVert as MoreVertIcon,
  SvgTableTune as TableTuneIcon,
  SvgVisibilityOff as VisibilityOffIcon,
  SvgCheck as CheckIcon,
  SvgChevron as ChevronIcon,
  SvgCircle as CircleIcon,
  SvgCheckBold as CheckBoldIcon,
  SvgCheckIndeterminateSmallBold as CheckIndeterminateSmallBoldIcon,
  SvgArrowDropDown as ArrowDropDownIcon,
};
