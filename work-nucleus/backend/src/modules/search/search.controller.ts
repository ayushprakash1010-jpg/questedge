import { Controller, Get, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SearchService } from './search.service';
import { UserTypes } from '../../auth/decorators/user-types.decorator';
import { UserType } from '@prisma/client';

@ApiTags('Search')
@ApiBearerAuth()
@Controller('api/v1/search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @UserTypes(
    UserType.COMPANY_ADMIN,
    UserType.COMPANY_USER,
    UserType.PLATFORM_ADMIN,
    UserType.RECRUITER,
    UserType.CANDIDATE,
  )
  @ApiOperation({ summary: 'Multi-portal global search scoped to active user context' })
  search(@Req() req: any, @Query('q') q: string) {
    return this.searchService.searchForUser(req.user, q);
  }
}
