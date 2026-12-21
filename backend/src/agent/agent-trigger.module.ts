import { Module } from '@nestjs/common';
import { AgentConfig } from './agent.config';
import { AgentTriggerService } from './agent-trigger.service';

/**
 * A configuração do agente e o acionamento da tarefa. Separado das rotas do
 * agente porque o módulo de chamados aciona e as rotas leem chamados: assim
 * um não importa o outro em círculo.
 */
@Module({
  providers: [AgentConfig, AgentTriggerService],
  exports: [AgentConfig, AgentTriggerService],
})
export class AgentTriggerModule {}
