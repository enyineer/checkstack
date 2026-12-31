/**
 * The screens a browser check can emulate. The backend renders with these sizes
 * and the editor exports them as the recording's viewport, so both read ONE table.
 */
export const DEVICE_PRESET_IDS = ["desktop", "desktop-hd", "tablet", "mobile"] as const;
export type DevicePresetId = (typeof DEVICE_PRESET_IDS)[number];

export interface DeviceViewport {
  width: number;
  height: number;
  isMobile: boolean;
}

export const DEVICE_VIEWPORTS: Record<DevicePresetId, DeviceViewport> = {
  desktop: { width: 1280, height: 720, isMobile: false },
  "desktop-hd": { width: 1920, height: 1080, isMobile: false },
  tablet: { width: 820, height: 1180, isMobile: true },
  mobile: { width: 390, height: 844, isMobile: true },
};

/** The viewport of a preset name; undefined for an unknown name. */
export function viewportOfDevice({ device }: { device: unknown }): DeviceViewport | undefined {
  return typeof device === "string" && Object.hasOwn(DEVICE_VIEWPORTS, device)
    ? DEVICE_VIEWPORTS[device as DevicePresetId]
    : undefined;
}
