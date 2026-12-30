import { IsString, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString()
  @MaxLength(128)
  current!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72)
  next!: string;
}
