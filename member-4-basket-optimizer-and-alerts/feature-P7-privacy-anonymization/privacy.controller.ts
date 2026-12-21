import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { CurrentUser, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { DeleteAccountDto } from './dto/privacy.dto.js';
import { PrivacyService } from './privacy.service.js';

/** P7 privacy centre: data export, account deletion, request history. */
@Controller('api/privacy')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('rules')
  rules() {
    return this.privacy.rules();
  }

  @Get('export')
  @UseGuards(SessionAuthGuard)
  async export(@CurrentUser() user: SessionUser, @Res({ passthrough: true }) res: Response) {
    const data = await this.privacy.export(user.id);
    res.setHeader('Content-Disposition', `attachment; filename="brandtruth-data-${user.id}.json"`);
    return data;
  }

  @Get('requests')
  @UseGuards(SessionAuthGuard)
  requests(@CurrentUser() user: SessionUser) {
    return this.privacy.requests(user.id);
  }

  /** Anonymizes the account, then signs the user out. */
  @Post('delete')
  @HttpCode(200)
  @UseGuards(SessionAuthGuard)
  async delete(@CurrentUser() user: SessionUser, @Body() dto: DeleteAccountDto, @Req() req: Request) {
    const result = await this.privacy.deleteAccount(user.id, dto.password);
    await new Promise<void>((resolve) => req.session.destroy(() => resolve()));
    return result;
  }
}
