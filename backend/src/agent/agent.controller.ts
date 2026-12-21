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
import {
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
}
