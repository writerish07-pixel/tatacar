import { IsOptional, IsString, MaxLength } from 'class-validator';
import { IsNewPassword } from '../../common/logins';

export class ChangePasswordDto {
  /** Not asked at the first sign-in: the person has just typed it. */
  @IsOptional()
  @IsString()
  @MaxLength(128)
  current?: string;

  @IsNewPassword()
  next!: string;
}
