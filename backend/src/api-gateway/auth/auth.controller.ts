import { CurrentUser, Public } from '@nestjs/authentication';
import { Body, Controller, Get, HttpCode, Patch, Post, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';
import { type AuthResult, ChangePasswordDto, LoginDto, type PublicUser, RegisterDto } from '../../contracts/auth.contracts.js';
import { AuthClient } from './auth-client.service.js';
import { SESSION_COOKIE } from './cookie-auth.provider.js';

@Controller('auth')
export class AuthController {
  private readonly cookieOptions: CookieOptions;
  private readonly sessionTtlMs: number;

  constructor(
    private readonly authClient: AuthClient,
    config: ConfigService,
  ) {
    this.cookieOptions = {
      httpOnly: true, // el JS del navegador no puede leer el token
      sameSite: 'lax',
      secure: config.get('COOKIE_SECURE', 'false') === 'true',
      path: '/',
    };
    this.sessionTtlMs = Number(config.get('SESSION_TTL_SECONDS', 3600)) * 1000;
  }

  @Public()
  @Post('register')
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response) {
    return this.startSession(await this.authClient.register(dto), res);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    return this.startSession(await this.authClient.login(dto), res);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE, this.cookieOptions);
  }

  @Get('me')
  me(@CurrentUser() user: PublicUser) {
    return { user };
  }

  @Patch('password')
  @HttpCode(204)
  async changePassword(@CurrentUser() user: PublicUser, @Body() dto: ChangePasswordDto) {
    await this.authClient.changePassword({
      userId: user.id,
      currentPassword: dto.currentPassword,
      newPassword: dto.newPassword,
    });
  }

  private startSession({ accessToken, user }: AuthResult, res: Response) {
    res.cookie(SESSION_COOKIE, accessToken, { ...this.cookieOptions, maxAge: this.sessionTtlMs });
    return { user };
  }
}
