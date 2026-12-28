import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { CurrentUser, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { businessRules } from '../common/rules.config.js';
import { CreateSubmissionDto } from './dto/create-submission.dto.js';
import type { UploadedEvidenceFile } from './evidence-storage.service.js';
import { SubmissionService } from './submission.service.js';

/** C4 REST endpoints. Thin: read the request, call SubmissionService, return its result. */
@Controller('api/submissions')
@UseGuards(SessionAuthGuard)
export class SubmissionController {
  constructor(private readonly submissionService: SubmissionService) {}

  /** multipart/form-data: fields from CreateSubmissionDto + 1–3 files in "evidence". */
  @Post()
  @UseInterceptors(
    FilesInterceptor('evidence', businessRules.maxEvidenceFiles, {
      limits: { fileSize: businessRules.maxEvidenceBytes, files: businessRules.maxEvidenceFiles },
    }),
  )
  create(
    @CurrentUser() user: SessionUser,
    @Body() dto: CreateSubmissionDto,
    @UploadedFiles() files: UploadedEvidenceFile[] | undefined,
  ) {
    return this.submissionService.create(user, dto, files ?? []);
  }

  /** My Submissions. */
  @Get()
  mine(@CurrentUser() user: SessionUser) {
    return this.submissionService.listMine(user.id);
  }

  @Get('form-options')
  formOptions() {
    return this.submissionService.formOptions();
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.submissionService.findView(id);
  }

  /** Streams an evidence file to logged-in users (voters and moderators need to see it). */
  @Get(':id/evidence/:evidenceId')
  async evidence(
    @Param('id', ParseIntPipe) id: number,
    @Param('evidenceId', ParseIntPipe) evidenceId: number,
    @Res() res: Response,
  ) {
    const file = await this.submissionService.getEvidenceFile(id, evidenceId);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.originalName)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(file.path);
  }
}
