import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Request } from "express";
import { z } from "zod";
import { IMPORT_MAX_FILE_BYTES, importListQuerySchema } from "@atlas/contracts";
import type {
  ImportJob,
  ImportJobPage,
  ImportListQuery,
  ImportRejectReport,
} from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { getRequestId } from "../common/request-id/request-id.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RateLimit } from "../rate-limit/rate-limit.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import type { UploadedFileLike } from "./file.js";
import { ImportsService } from "./imports.service.js";

// The upload is bounded by multer before the handler runs (10 MiB, one file, memory storage), so
// an oversize body never reaches Storage or the database. `file` is the multipart field the web
// form (CRM-047) posts. The route audit and authz matrix cover this controller like any other.
@Controller("organizations/:orgId/imports")
@OrgScoped()
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get()
  @RequireCapability("imports.read")
  list(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Query(new ZodValidationPipe(importListQuerySchema)) query: ImportListQuery,
  ): Promise<ImportJobPage> {
    return this.imports.list(user, orgId, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireCapability("imports.write")
  // Uploads are heavyweight (10 MiB parse + queue + worker): 30 per hour per user. The polling
  // GETs stay unlimited so progress screens keep working under the limit.
  @RateLimit({ limit: 30, windowSec: 3600 })
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: IMPORT_MAX_FILE_BYTES, files: 1 },
    }),
  )
  create(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Req() request: Request,
    @UploadedFile() file: UploadedFileLike | undefined,
  ): Promise<ImportJob> {
    return this.imports.create(user, orgId, getRequestId(request), file);
  }

  @Get(":importId/reject-report")
  @RequireCapability("imports.read")
  rejectReport(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("importId", new ZodValidationPipe(z.uuid())) importId: string,
  ): Promise<ImportRejectReport> {
    return this.imports.rejectReport(user, orgId, importId);
  }

  @Get(":importId")
  @RequireCapability("imports.read")
  get(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("importId", new ZodValidationPipe(z.uuid())) importId: string,
  ): Promise<ImportJob> {
    return this.imports.get(user, orgId, importId);
  }
}
