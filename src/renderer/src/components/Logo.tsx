import { MARKS } from '../../../shared/marks'

/** The pen nib, drawn the way the current style would draw it. */
export function Logo({ style }: { style: string }) {
  const { viewBox, art } = MARKS[style].logo
  // The art is a constant from our own source, shared with the script that makes the app icons.
  return <svg viewBox={viewBox} aria-hidden="true" dangerouslySetInnerHTML={{ __html: art }} />
}
