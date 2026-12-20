import type { ResultBodySection, ResultSection } from "@checkstack/common";

/**
 * Captured pictures (a browser check's per-step screenshots) arrive as binary
 * body sections with an `image/*` content type and the bytes as base64. The
 * viewer shows consecutive pictures as ONE strip with labels and a lightbox,
 * instead of one hex-dump tab per picture.
 */

export interface StripImage {
  /** The section id the picture came from. */
  id: string;
  /** What the picture shows, e.g. "3. Click button 'Sign in'". */
  label: string;
  /** `data:` URL. */
  src: string;
  byteLength: number;
  /**
   * Set when there is no picture: why ("No screenshot: larger than the 150 KB
   * limit"). The strip draws a placeholder tile of the picture's size, so a
   * missing screenshot is visible and the strip does not jump.
   */
  omitted?: string;
}

export type DisplayEntry =
  | { kind: "section"; section: ResultSection }
  | { kind: "strip"; id: string; images: StripImage[] };

/** Image types the strip draws (SVG is excluded: a data URL image would run no scripts, but it is not a screenshot). */
const IMAGE_TYPE = /^image\/(png|jpeg|webp|gif)$/;

/** Whether a section is a captured picture the strip can draw. */
export function isImageSection(section: ResultSection): section is ResultBodySection {
  return (
    section.kind === "body" &&
    section.binary === true &&
    section.contentType !== undefined &&
    IMAGE_TYPE.test(section.contentType)
  );
}

/** The picture's own caption: the part after the section label's last " · ". */
export function imageCaption({ label }: { label: string }): string {
  const index = label.lastIndexOf(" · ");
  return index === -1 ? label : label.slice(index + 3);
}

/** Group runs of consecutive picture sections into strips; other sections stay as they are. */
export function groupImageSections({
  sections,
}: {
  sections: readonly ResultSection[];
}): DisplayEntry[] {
  const entries: DisplayEntry[] = [];
  for (const section of sections) {
    if (!isImageSection(section)) {
      entries.push({ kind: "section", section });
      continue;
    }
    const image: StripImage = {
      id: section.id,
      label: imageCaption({ label: section.label }),
      src: `data:${section.contentType};base64,${section.text}`,
      byteLength: section.byteLength,
      ...(section.omitted === undefined ? {} : { omitted: section.omitted }),
    };
    const last = entries.at(-1);
    if (last?.kind === "strip") last.images.push(image);
    else entries.push({ kind: "strip", id: section.id, images: [image] });
  }
  return entries;
}

/** The id an entry is shown under (a strip uses its first picture's). */
export function entryId({ entry }: { entry: DisplayEntry }): string {
  return entry.kind === "strip" ? entry.id : entry.section.id;
}

/** Whether `sectionId` is shown by the entry (any picture of a strip counts). */
export function entryHolds({
  entry,
  sectionId,
}: {
  entry: DisplayEntry;
  sectionId: string;
}): boolean {
  return entry.kind === "strip"
    ? entry.images.some((image) => image.id === sectionId)
    : entry.section.id === sectionId;
}

/** Tab text of a strip: "Screenshots · 5". */
export function stripTabLabel({ images }: { images: readonly StripImage[] }): string {
  return `Screenshots · ${images.length}`;
}

/** Index of the next picture, wrapping, in a direction. */
export function stepIndex({
  index,
  count,
  direction,
}: {
  index: number;
  count: number;
  direction: -1 | 1;
}): number {
  if (count <= 0) return 0;
  return (index + direction + count) % count;
}

/**
 * Index of the next real picture in a direction, wrapping and skipping the
 * placeholder tiles (they have nothing to enlarge). Stays put when no other
 * picture exists.
 */
export function stepPicture({
  images,
  index,
  direction,
}: {
  images: readonly StripImage[];
  index: number;
  direction: -1 | 1;
}): number {
  let next = index;
  for (let tries = 0; tries < images.length; tries += 1) {
    next = stepIndex({ index: next, count: images.length, direction });
    if (images[next]?.omitted === undefined) return next;
  }
  return index;
}

/** Number of tiles that hold a real picture. */
export function pictureCount({ images }: { images: readonly StripImage[] }): number {
  return images.filter((image) => image.omitted === undefined).length;
}
