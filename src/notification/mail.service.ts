import { Injectable, Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';

/**
 * Sends email through SMTP with nodemailer. Email is optional: without SMTP_HOST
 * in .env nothing is sent and the in-app notification is still created.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter = process.env.SMTP_HOST
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT ?? 587),
        secure: process.env.SMTP_SECURE === 'true',
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
      })
    : null;

  get enabled(): boolean {
    return this.transporter !== null;
  }

  /** Returns true when the email was handed to the SMTP server. Never throws. */
  async send(to: string, subject: string, text: string): Promise<boolean> {
    if (!this.transporter) return false;
    try {
      await this.transporter.sendMail({ from: process.env.MAIL_FROM ?? 'BrandTruth <alerts@brandtruth.test>', to, subject, text });
      return true;
    } catch (error) {
      this.logger.warn(`Email to ${to} failed: ${(error as Error).message}`);
      return false;
    }
  }
}
