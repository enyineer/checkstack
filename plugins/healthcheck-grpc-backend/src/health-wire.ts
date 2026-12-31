/**
 * Protobuf wire format of the standard gRPC health protocol
 * (`grpc.health.v1.Health/Check`):
 *
 * ```proto
 * message HealthCheckRequest  { string service = 1; }
 * message HealthCheckResponse { ServingStatus status = 1; }  // enum, varint
 * ```
 *
 * Hand-encoded because the two messages are tiny and this keeps the plugin
 * free of a protobuf runtime. A real health server (Go, Java, Envoy, ...)
 * rejects anything but this encoding.
 */

function encodeVarint({ value }: { value: number }): number[] {
  const bytes: number[] = [];
  let remaining = value;
  while (remaining > 0x7F) {
    bytes.push((remaining & 0x7F) | 0x80);
    remaining = Math.floor(remaining / 128);
  }
  bytes.push(remaining);
  return bytes;
}

/** Read a varint at `offset`; returns the value and the next offset. */
function readVarint({
  data,
  offset,
}: {
  data: Uint8Array;
  offset: number;
}): { value: number; next: number } {
  let value = 0;
  let shift = 0;
  let position = offset;
  while (position < data.length) {
    const byte = data[position] ?? 0;
    position += 1;
    value += (byte & 0x7F) * 2 ** shift;
    if ((byte & 0x80) === 0) return { value, next: position };
    shift += 7;
  }
  throw new Error("Malformed health response: truncated varint");
}

/** Encode `HealthCheckRequest`. An empty service is the empty message. */
export function encodeHealthRequest({ service }: { service: string }): Buffer {
  const text = Buffer.from(service, "utf8");
  if (text.length === 0) return Buffer.alloc(0);
  return Buffer.concat([
    Buffer.from([0x0A, ...encodeVarint({ value: text.length })]),
    text,
  ]);
}

/**
 * Decode `HealthCheckResponse` to its numeric `status` (0 when the field is
 * absent, the proto3 default). Unknown fields are skipped.
 */
export function decodeHealthResponse({ data }: { data: Uint8Array }): {
  status: number;
} {
  let status = 0;
  let offset = 0;
  while (offset < data.length) {
    const tag = readVarint({ data, offset });
    offset = tag.next;
    const field = Math.floor(tag.value / 8);
    const wireType = tag.value % 8;
    if (wireType === 0) {
      const varint = readVarint({ data, offset });
      offset = varint.next;
      if (field === 1) status = varint.value;
    } else if (wireType === 2) {
      const length = readVarint({ data, offset });
      offset = length.next + length.value;
    } else {
      throw new Error(`Malformed health response: unsupported wire type ${wireType}`);
    }
  }
  return { status };
}
