---
"@checkstack/logstream-common": minor
"@checkstack/logstream-backend": patch
"@checkstack/ingest-utils": patch
"@checkstack/satellite": patch
---

One bad log line no longer costs other lines.

- Text the database cannot store (such as a NUL character) is cleaned up on arrival. Should a write still fail because of one value, only the refused line is dropped and counted on the stream. The error and pattern counts of the other lines are kept.
- Numeric levels of the pino and bunyan loggers are understood: 30 is info, 40 warn, 50 error and 60 fatal. They were stored as fatal. Any other number outside the OpenTelemetry range counts as "no severity". Levels 10 and 20 are OpenTelemetry numbers too and are still read as info and error; send level names or map them in the stream's value mapping if your logger writes debug lines.
- A batch from a satellite is read line by line. A line that cannot be read is counted as dropped in transit, and the rest of the batch is stored.
- A full satellite buffer no longer loses track of a quiet stream's newest line.
- A syslog connection that sends an endless length prefix is reset instead of being buffered.
- Lines with a very large number of attributes are capped quickly.

`@checkstack/logstream-common` exports `readSatelliteLogLine` and `ReceivedSatelliteLogBatchSchema`.
