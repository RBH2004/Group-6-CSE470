import { IsIn, IsString, Length, Matches } from 'class-validator';

/** Sandbox card details. Only the last 4 digits are stored; nothing is sent anywhere. */
export class UpgradeDto {
  @IsIn(['pro'])
  planCode: 'pro';

  @Matches(/^[\d ]{12,23}$/, { message: 'Enter the card number (digits only).' })
  cardNumber: string;

  @Matches(/^(0[1-9]|1[0-2])\/\d{2}$/, { message: 'Expiry must be MM/YY.' })
  expiry: string;

  @Matches(/^\d{3,4}$/, { message: 'CVC must be 3 or 4 digits.' })
  cvc: string;

  @IsString()
  @Length(2, 80)
  cardholder: string;
}
