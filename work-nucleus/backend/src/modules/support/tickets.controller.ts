import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { readNumber, readPage } from '../../common/read-number.util';
import { TicketsService } from './tickets.service';
import { Roles } from '../../auth/decorators/roles.decorator';
import { getSupportActorId } from '../../auth/support-role.util';
import { Role } from '@prisma/client';
import { CreateTicketDto } from './dto/create-ticket.dto';
import { UpdateTicketDto } from './dto/update-ticket.dto';
import { CreateNoteDto } from './dto/create-note.dto';
import { EscalateTicketDto } from './dto/escalate-ticket.dto';
import { AssignTicketDto } from './dto/support-operations.dto';

@ApiTags('Support Tickets')
@ApiBearerAuth()
@Roles(Role.SUPPORT_REP, Role.SUPPORT_ADMIN)
@Controller('api/v1/support/tickets')
export class TicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a support ticket' })
  createTicket(@Body() dto: CreateTicketDto, @Req() req: any) {
    return this.ticketsService.createTicket(dto, getSupportActorId(req.user) || req.user.id);
  }

  @Get()
  @ApiOperation({ summary: 'List support tickets with filters' })
  listTickets(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('priority') priority?: string,
    @Query('orgId') orgId?: string,
    @Query('assigneeId') assigneeId?: string,
    @Query('category') category?: string,
  ) {
    return this.ticketsService.listTickets({
      page: readPage(page),
      limit: readNumber(limit, 20, 100),
      status,
      priority,
      orgId,
      assigneeId,
      category,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get ticket detail with notes and escalations' })
  getTicket(@Param('id') id: string) {
    return this.ticketsService.getTicket(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update ticket status, priority, or assignee' })
  updateTicket(
    @Param('id') id: string,
    @Body() dto: UpdateTicketDto,
    @Req() req: any,
  ) {
    return this.ticketsService.updateTicket(id, dto, getSupportActorId(req.user));
  }

  @Post(':id/notes')
  @ApiOperation({ summary: 'Add a note to a ticket' })
  addNote(
    @Param('id') id: string,
    @Body() dto: CreateNoteDto,
    @Req() req: any,
  ) {
    return this.ticketsService.addNote(id, dto, getSupportActorId(req.user) || req.user.id);
  }

  @Post(':id/assign')
  @ApiOperation({ summary: 'Assign or reassign a ticket' })
  assignTicket(
    @Param('id') id: string,
    @Body() body: AssignTicketDto,
    @Req() req: any,
  ) {
    return this.ticketsService.assignTicket(id, body.assigneeId, getSupportActorId(req.user));
  }

  @Post(':id/escalate')
  @ApiOperation({ summary: 'Escalate a ticket' })
  escalateTicket(
    @Param('id') id: string,
    @Body() dto: EscalateTicketDto,
    @Req() req: any,
  ) {
    return this.ticketsService.escalateTicket(id, dto, getSupportActorId(req.user) || req.user.id);
  }

  @Post(':id/resolve')
  @ApiOperation({ summary: 'Resolve a ticket' })
  resolveTicket(@Param('id') id: string, @Req() req: any) {
    return this.ticketsService.resolveTicket(id, getSupportActorId(req.user));
  }

  @Post(':id/close')
  @ApiOperation({ summary: 'Close a ticket' })
  closeTicket(@Param('id') id: string, @Req() req: any) {
    return this.ticketsService.closeTicket(id, getSupportActorId(req.user));
  }
}
