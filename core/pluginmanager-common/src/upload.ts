import { z } from "zod";

/** What `POST /api/pluginmanager/upload-tarball` answers: the stored file, or why it was refused. */
export const pluginUploadAnswerSchema = z.object({
  artifactId: z.string().optional(),
  error: z.string().optional(),
});
