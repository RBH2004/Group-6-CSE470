import { IsEnum } from 'class-validator';
import { VoteDecision } from '../../entities/community.entities.js';

export class VoteDto {
  @IsEnum(VoteDecision, { message: 'decision must be "confirm" or "dispute".' })
  decision: VoteDecision;
}
