import { IsEmail, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { UserRole, VehicleType } from '@prisma/client';
import { IsLoginId, IsNewPassword } from '../../common/logins';

export class CreateUserDto {
  @IsLoginId()
  salesTeamId!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsNewPassword()
  password!: string;

  @IsEnum(UserRole)
  role!: UserRole;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(9)
  hierarchyLevel?: number;

  /** Their direct senior: team leader, sales manager or GM. */
  @IsOptional()
  @IsString()
  reportsToId?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10000000)
  discountCap?: number;
}
