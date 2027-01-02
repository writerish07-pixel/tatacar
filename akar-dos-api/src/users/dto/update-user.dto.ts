import { IsEnum, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { UserRole, UserStatus, VehicleType } from '@prisma/client';
import { IsLoginId, IsNewPassword } from '../../common/logins';

export class UpdateUserDto {
  @IsOptional()
  @IsLoginId()
  salesTeamId?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  /** Largest extra discount this person may give or approve without asking. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10000000)
  discountCap?: number;

  /** Sets a new password, which the person must change, and signs them out everywhere. */
  @IsOptional()
  @IsNewPassword()
  password?: string;

  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType;

  /** Their direct senior: team leader, sales manager or GM. */
  @IsOptional()
  @IsString()
  reportsToId?: string | null;
}
