import { keyStore } from "./keystore";
import { createJwtService } from "./jwt-core";

/**
 * The platform's internal JWT service (service-to-service, app-principal and
 * user-principal tokens), backed by the shared KeyStore. Claim rules live in
 * `jwt-core.ts`: internal tokens carry our issuer and never an audience.
 */
export const jwtService = createJwtService({ keys: keyStore });
