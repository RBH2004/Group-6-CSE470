import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser, SessionAuthGuard } from '../auth/guards/auth.guards.js';
import type { SessionUser } from '../auth/session-user.js';
import { BasketService } from './basket.service.js';
import { OptimizeBasketDto, SaveBasketDto } from './dto/basket.dto.js';

/** C9 – smart basket. Optimizing is open to guests; saving needs a login. */
@Controller('api')
export class BasketController {
  constructor(private readonly baskets: BasketService) {}

  @Get('basket')
  demo() {
    return this.baskets.demo();
  }

  @Post('basket/optimize')
  @HttpCode(200)
  optimize(@Body() dto: OptimizeBasketDto) {
    return this.baskets.optimize(dto.items);
  }

  @Get('baskets')
  @UseGuards(SessionAuthGuard)
  list(@CurrentUser() user: SessionUser) {
    return this.baskets.list(user.id);
  }

  @Post('baskets')
  @UseGuards(SessionAuthGuard)
  create(@CurrentUser() user: SessionUser, @Body() dto: SaveBasketDto) {
    return this.baskets.create(user.id, dto);
  }

  @Get('baskets/:id')
  @UseGuards(SessionAuthGuard)
  get(@CurrentUser() user: SessionUser, @Param('id', ParseIntPipe) id: number) {
    return this.baskets.get(user.id, id);
  }

  @Put('baskets/:id')
  @UseGuards(SessionAuthGuard)
  update(@CurrentUser() user: SessionUser, @Param('id', ParseIntPipe) id: number, @Body() dto: SaveBasketDto) {
    return this.baskets.update(user.id, id, dto);
  }

  @Delete('baskets/:id')
  @UseGuards(SessionAuthGuard)
  remove(@CurrentUser() user: SessionUser, @Param('id', ParseIntPipe) id: number) {
    return this.baskets.remove(user.id, id);
  }
}
