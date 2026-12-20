import { Equals, IsString, Length } from 'class-validator';

/** P7: deleting an account needs the password and the word DELETE typed out. */
export class DeleteAccountDto {
  @IsString()
  @Length(1, 100)
  password: string;

  @Equals('DELETE', { message: 'Type DELETE to confirm.' })
  confirm: string;
}
