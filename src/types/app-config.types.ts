import type { ProviderOptions } from './provider.types.ts';

export type AppConfig = {
  providerName: string;
  model: string | undefined;
  providerOptions: ProviderOptions;
  http: { host: string; port: number; token: string };
  execution: { enabled: boolean; timeoutMs: number };
  conversation?: {
    webhookToken: string;
    kestraWebhook: string;
    workspaceId: string;
    roomId: string;
    agentId: string;
    agentToken: string;
    rocketUrl: string;
    stateDirectory: string;
  } | undefined;
  langfuse: {
    url: string; publicUrl: string; projectId: string; environment: string | undefined;
    publicKey: string; secretKey: string;
  };
};
