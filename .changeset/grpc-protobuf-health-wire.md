---
"@checkstack/healthcheck-grpc-backend": patch
---

The gRPC health check now speaks the real `grpc.health.v1.Health/Check` protobuf wire format. It previously sent JSON, so standard health servers (Go, Java, Envoy, grpc-js) rejected every request with `INTERNAL: Error deserializing request`. A gRPC `NOT_FOUND` answer for an unknown service is now reported as the assertable status `SERVICE_UNKNOWN` instead of failing the run as a transport error.
