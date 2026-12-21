import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AgentTokenGuard } from './agent-token.guard';
import { AgentService } from './agent.service';
import { CreateTriageDto } from './dto/create-triage.dto';
import { ProposedFixDto } from './dto/proposed-fix.dto';
import { FixResultDto } from './dto/fix-result.dto';
import {
  AgentFixesQueryDto,
  AgentQueueQueryDto,
  AgentSearchQueryDto,
} from './dto/agent-queries.dto';

/**
 * As rotas do agente de triagem (a tarefa agendada do Claude Code), com o
 * AGENT_API_TOKEN. Fora do painel: o Caddy encaminha /agent/* direto à API.
 */
@Controller('agent')
@UseGuards(AgentTokenGuard)
export class AgentController {
  constructor(private readonly agentService: AgentService) {}

  @Get('queue')
  getQueue(@Query() query: AgentQueueQueryDto) {
    return this.agentService.getQueue(query);
  }

  @Get('sla-rules')
  getSlaRules() {
    return this.agentService.getSlaRules();
  }

  @Get('incidents')
  searchIncidents(@Query() query: AgentSearchQueryDto) {
    return this.agentService.searchIncidents(query);
  }

  @Get('incidents/:id')
  getIncident(@Param('id', ParseIntPipe) id: number) {
    return this.agentService.getIncident(id);
  }

  @Post('incidents/:id/triage')
  createTriage(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: CreateTriageDto,
  ) {
    return this.agentService.createTriage(id, body);
  }

  @Get('fixes')
  listFixes(@Query() query: AgentFixesQueryDto) {
    return this.agentService.listFixes(query);
  }

  @Post('fixes/:id/versions')
  reviseFix(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ProposedFixDto,
  ) {
    return this.agentService.reviseFix(id, body);
  }

  @Post('fixes/:id/result')
  recordFixResult(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: FixResultDto,
  ) {
    return this.agentService.recordFixResult(id, body);
  }
}
