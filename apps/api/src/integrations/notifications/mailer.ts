import nodemailer, { type Transporter } from 'nodemailer';
import type { Env } from '../../config/env';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}

export interface IMailer {
  isConfigured(): boolean;
  send(m: MailMessage): Promise<void>;
}

export class SmtpMailer implements IMailer {
  private transporter: Transporter | null = null;
  constructor(private readonly cfg: Env) {}
  isConfigured() {
    return Boolean(this.cfg.SMTP_HOST);
  }
  async send(m: MailMessage) {
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: this.cfg.SMTP_HOST,
        port: this.cfg.SMTP_PORT,
        secure: this.cfg.SMTP_PORT === 465,
        auth: this.cfg.SMTP_USER ? { user: this.cfg.SMTP_USER, pass: this.cfg.SMTP_PASSWORD } : undefined,
      });
    }
    await this.transporter.sendMail({ from: this.cfg.SMTP_FROM, ...m });
  }
}

/** Captures mail in memory (tests). */
export class MemoryMailer implements IMailer {
  readonly sent: MailMessage[] = [];
  isConfigured() {
    return true;
  }
  async send(m: MailMessage) {
    this.sent.push(m);
  }
}
