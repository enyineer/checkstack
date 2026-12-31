/** A version that has images: a release (`1.2.0`) or a candidate (`1.2.0-rc.3`). */
const PUBLISHED_VERSION = /^\d+\.\d+\.\d+(-rc\.\d+)?$/;

/**
 * The tag of the satellite image that fits this server.
 *
 * Releases and candidates tag all four images with their version, and only a
 * release also moves `latest`. So a server that runs a candidate or an older
 * release would get another version from `latest`. A build without a published
 * version (a local build) falls back to `latest`, the only tag that surely exists.
 */
export function satelliteImageTag({ releaseVersion }: { releaseVersion: string }): string {
  return PUBLISHED_VERSION.test(releaseVersion) && releaseVersion !== "0.0.0"
    ? releaseVersion
    : "latest";
}
