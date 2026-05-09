import { InvoiceController } from '../../_modules/invoice/controller';
import { InvoiceService } from '../../_modules/invoice/service';
import { InvoiceWebhookController } from '../../_modules/invoice/webhook.controller';
import { NRSVerificationService } from '../../_modules/nrs_verification/service';
import AuthMiddleware from '../../middlewares/auth.middleware';
import { NRSVerificationController } from '../../_modules/nrs_verification/controller';
import { PaymentService } from '../../_modules/payment/service';
import { PaymentController } from '../../_modules/payment/controller';
import { FxService } from '../../_modules/fx/service';
import { LedgerService } from '../../_modules/ledger/service';

interface ContainerInstances {
  authMiddleware: AuthMiddleware;

  invoiceService: InvoiceService;
  invoiceController: InvoiceController;
  invoiceWebHookController: InvoiceWebhookController;

  nrsVerificationService: NRSVerificationService;
  nrsVerificationController: NRSVerificationController;

  fxService: FxService;
  ledgerService: LedgerService;

  paymentService: PaymentService;
  paymentController: PaymentController;
}

class Container {
  private instances: ContainerInstances = {} as ContainerInstances;

  register<K extends keyof ContainerInstances>(
    identifier: K,
    value: ContainerInstances[K],
  ): void {
    this.instances[identifier] = value;
  }

  resolve<K extends keyof ContainerInstances>(
    identifier: K,
  ): ContainerInstances[K] {
    const instance = this.instances[identifier];

    if (instance === undefined) {
      throw new Error(`Instance not found for identifier: ${identifier}`);
    }

    return instance;
  }
}

const container = new Container();

container.register('authMiddleware', new AuthMiddleware());

container.register('invoiceService', new InvoiceService());

container.register(
  'invoiceController',
  new InvoiceController(container.resolve('invoiceService')),
);

container.register(
  'invoiceWebHookController',
  new InvoiceWebhookController(container.resolve('invoiceService')),
);

container.register('nrsVerificationService', new NRSVerificationService());

container.register(
  'nrsVerificationController',
  new NRSVerificationController(container.resolve('nrsVerificationService')),
);

container.register('fxService', new FxService());
container.register('ledgerService', new LedgerService());

container.register(
  'paymentService',
  new PaymentService(
    container.resolve('fxService'),
    container.resolve('ledgerService'),
  ),
);

container.register(
  'paymentController',
  new PaymentController(container.resolve('paymentService')),
);

export default container;
