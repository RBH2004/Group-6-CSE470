import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ProvenanceService } from './provenance.service.js';

/** P8 – public "Why verified?" panel data. */
@Controller('api')
export class ProvenanceController {
  constructor(private readonly provenance: ProvenanceService) {}

  @Get('listings/:id/provenance')
  forListing(@Param('id', ParseIntPipe) id: number) {
    return this.provenance.forListing(id);
  }

  @Get('observations/:id/provenance')
  forObservation(@Param('id', ParseIntPipe) id: number) {
    return this.provenance.forObservation(id);
  }
}
