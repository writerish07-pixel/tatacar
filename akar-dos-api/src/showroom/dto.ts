import { PaymentMode, PurchaseMode, LeadGrade } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEmail, IsEnum, IsIn, IsInt, IsNumber, IsObject, IsOptional,
  IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';

export class CreateLeadDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @Matches(/^[6-9]\d{9}$/, { message: 'Mobile must be a 10-digit Indian number' }) mobile!: string;
  @IsOptional() @Matches(/^[6-9]\d{9}$/, { message: 'Second mobile must be a 10-digit Indian number' }) altMobile?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsString() @MinLength(2) @MaxLength(60) source!: string;
  @IsString() @MaxLength(80) model!: string;
  @IsString() @MaxLength(40) fuel!: string;
  @IsOptional() @IsString() @MaxLength(120) variant?: string;
  @IsOptional() @IsString() @MaxLength(80) colour?: string;
  @IsOptional() @IsEnum(PurchaseMode) purchaseMode?: PurchaseMode;
  @IsOptional() @IsDateString() expectedDate?: string;
  @IsOptional() @IsString() @MaxLength(200) oldCar?: string;
  @IsOptional() @IsEnum(LeadGrade) grade?: LeadGrade;
  @IsBoolean() consent!: boolean;
  /** Left empty, the next salesperson in turn gets it. */
  @IsOptional() @IsUUID() assignedToId?: string;
  /** With no salesperson chosen: only take turns inside this senior's team. */
  @IsOptional() @IsUUID() teamOfId?: string;
}

export class FollowUpDto {
  @IsIn(['CALL', 'WHATSAPP', 'VISIT', 'NOTE']) type!: string;
  @IsString() @MinLength(3) @MaxLength(1000) note!: string;
  @IsDateString() nextFollowUpAt!: string;
  @IsOptional() @IsEnum(LeadGrade) grade?: LeadGrade;
}
export class LostDto {
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
  @IsOptional() @IsString() @MaxLength(120) lostTo?: string;
}
export class ReassignDto {
  @IsUUID() assignedToId!: string;
}

export class RequestDriveDto {
  @IsOptional() @IsDateString() preferredAt?: string;
}
export class ScheduleDriveDto {
  @IsUUID() unitId!: string;
  @IsDateString() scheduledAt!: string;
}
export class ReadyDriveDto {
  @IsUUID() unitId!: string;
}
export class DriveOutDto {
  @IsString() @MinLength(6) @MaxLength(30) licenceNo!: string;
  @IsInt() @Min(0) @Max(9999999) kmOut!: number;
}
export class DriveInDto {
  @IsInt() @Min(0) @Max(9999999) kmIn!: number;
  @IsString() @MinLength(2) @MaxLength(1000) feedback!: string;
}

export class FinanceDto {
  /** Through the showroom, or a bank the customer arranges. */
  @IsIn(['SHOWROOM', 'OWN_BANK']) by!: 'SHOWROOM' | 'OWN_BANK';
  @IsString() @MinLength(2) @MaxLength(80) bank!: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000000) amount?: number;
  @IsOptional() @IsInt() @Min(1) @Max(120) months?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(40) rate?: number;
}
export class CreateQuotationDto {
  @IsUUID() priceListId!: string;
  @IsString() @MinLength(2) @MaxLength(80) colour!: string;
  @IsArray() @ArrayMaxSize(60) @IsString({ each: true }) chosenCodes!: string[];
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000000) additionalDiscount!: number;
  @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) accessoryIds!: string[];
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000000) sss?: number;
  @IsOptional() @ValidateNested() @Type(() => FinanceDto) finance?: FinanceDto;
}
/** What the printed papers need about the customer. Empty text clears a field. */
export class LeadDetailsDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @Matches(/^$|^[6-9]\d{9}$/, { message: 'Second mobile must be a 10-digit Indian number' }) altMobile?: string;
  @IsOptional() @Matches(/^$|^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: 'Email is not valid' }) @MaxLength(120) email?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(200) oldCar?: string;
  @IsOptional() @IsString() @MaxLength(120) guardian?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @Matches(/^$|^[1-9]\d{5}$/, { message: 'PIN code must have 6 digits' }) pin?: string;
  @IsOptional() @IsString() @MaxLength(400) registrationAddress?: string;
  @IsOptional() @Matches(/^$|^[A-Z]{5}\d{4}[A-Z]$/, { message: 'PAN must look like ABCDE1234F' }) pan?: string;
  @IsOptional() @Matches(/^$|^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, { message: 'GST number must have 15 characters, like 08ABCDE1234F1Z5' }) gstin?: string;
  @IsOptional() @Matches(/^$|^\d{4}-\d{2}-\d{2}$/, { message: 'Date of birth is not valid' }) dob?: string;
  @IsOptional() @IsString() @MaxLength(120) company?: string;
  @IsOptional() @IsString() @MaxLength(80) designation?: string;
  @IsOptional() @IsString() @MaxLength(80) use?: string;
  @IsOptional() @Matches(/^$|^(19|20)\d{2}$/, { message: 'Year of the old car is not valid' }) oldCarYear?: string;
  @IsOptional() @Matches(/^\d{0,9}$/, { message: 'Value of the old car must be a number' }) oldCarValue?: string;
}
export class DecisionDto {
  @IsBoolean() approve!: boolean;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class CreateBookingDto {
  @IsUUID() quotationId!: string;
  @IsEnum(PurchaseMode) purchaseMode!: PurchaseMode;
  @IsOptional() @IsDateString() promisedDate?: string;
  /** Needed only if the quotation has no colour. */
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) colour?: string;
  @IsOptional() @IsString() @MaxLength(120) deliveryPlace?: string;
  @IsOptional() @IsString() @MaxLength(500) instructions?: string;
}
export class ColourDto {
  @IsString() @MinLength(2) @MaxLength(80) colour!: string;
}
export class AccessoriesDto {
  @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) accessoryIds!: string[];
}
export class StepDto {
  @IsObject() data!: Record<string, unknown>;
}
export class ReasonDto {
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}
export class PaymentDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(100000000) amount!: number;
  @IsEnum(PaymentMode) mode!: PaymentMode;
  @IsOptional() @IsString() @MaxLength(80) reference?: string;
}
/** Sent with a file, so the amount arrives as text. */
export class ProofDto {
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(100000000) amount!: number;
  @IsEnum(PaymentMode) mode!: PaymentMode;
  @IsOptional() @IsString() @MaxLength(80) reference?: string;
}
export class DocumentDto {
  @IsString() @MinLength(2) @MaxLength(60) kind!: string;
}
export class RefundDto {
  @IsString() @MinLength(3) @MaxLength(80) reference!: string;
}

export class CustomerCheckDto {
  @IsIn(['STILL_LOOKING', 'BOOKED_WITH_US', 'BOUGHT_ELSEWHERE', 'NO_ANSWER']) outcome!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class UnmatchedDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(100000000) amount!: number;
  @IsEnum(PaymentMode) mode!: PaymentMode;
  @IsString() @MinLength(3) @MaxLength(80) reference!: string;
  @IsOptional() @IsString() @MaxLength(120) payerName?: string;
  @IsOptional() @Matches(/^[6-9]\d{9}$/, { message: 'Mobile must be a 10-digit Indian number' }) mobile?: string;
  @IsDateString() receivedOn!: string;
}
export class LinkReceiptDto {
  @IsOptional() @IsUUID() bookingId?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class UnitStatusDto {
  @IsIn(['AVAILABLE', 'DEMO', 'TRANSIT', 'BLOCKED']) status!: 'AVAILABLE' | 'DEMO' | 'TRANSIT' | 'BLOCKED';
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}
export class ImportDto {
  @IsArray() @ArrayMaxSize(5000) @IsObject({ each: true }) rows!: Array<Record<string, string | number | boolean | null>>;
  /** The file is the whole list: what is not in it is no longer sold or in stock. */
  @IsOptional() @IsBoolean() full?: boolean;
}
export class LetterFileDto {
  /** Words and table borders of the PDF, read on the owner's device. */
  @IsString() @MaxLength(4000000) pages!: string;
  @IsString() @MinLength(1) @MaxLength(255) name!: string;
}
class LetterPickDto {
  @IsUUID() id!: string;
  /** Empty: no offer for this car. */
  @IsString() @MaxLength(400) row!: string;
}
export class ApplyLetterDto {
  @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => LetterPickDto) picks!: LetterPickDto[];
  /** Offers that are not in the letter and stay. */
  @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) keep!: string[];
}
export class SettingsDto {
  @IsObject() values!: Record<string, unknown>;
}

export class ListDto {
  @IsOptional() @IsString() @MaxLength(80) q?: string;
  @IsOptional() @IsString() @MaxLength(30) view?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
}
export class RangeDto {
  @IsDateString() from!: string;
  @IsDateString() to!: string;
}
