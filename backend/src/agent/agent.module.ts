import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageModule } from '../storage/storage.module';
import { TeamAlertsModule } from '../team-alerts/team-alerts.module';
import { IncidentsModule } from '../incidents/incidents.module';
import { AgentTriggerModule } from './agent-trigger.module';
import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';
import { AgentTokenGuard } from './agent-token.guard';

/** As rotas /agent, que o agente de triagem usa para ler chamados e gravar triagens. */
@Module({
  imports: [
    PrismaModule,
    StorageModule,
    TeamAlertsModule,
    IncidentsModule,
    AgentTriggerModule,
  ],
  controllers: [AgentController],
  providers: [AgentService, AgentTokenGuard],
})
export class AgentModule {}
