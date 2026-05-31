import { Ban, CheckCircle2, CreditCard, Loader2, ReceiptText, Search, Split, WalletCards } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useOrders } from '../../hooks/useOrders';
import { orderService } from '../../services/orderService';
import { formatFirebaseWriteError } from '../../utils/firebaseErrors';
import { formatPrice } from '../../utils/format';
import { formatAdditionalOption, getAdditionalOptions } from '../../utils/orderItems';

const paymentMethods = [
  { value: 'efectivo', label: 'Efectivo', icon: WalletCards },
  { value: 'tarjeta', label: 'Tarjeta', icon: CreditCard },
  { value: 'transferencia', label: 'Transferencia', icon: ReceiptText },
  { value: 'qr', label: 'QR', icon: CreditCard },
];

const statusLabels = {
  pendiente_pago: 'Pendiente de pago',
  pagado: 'Pagado',
  en_preparacion: 'En preparación',
  listo: 'Listo',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

const getOrderLabel = (order) => {
  const customerName = String(order.customerName || order.orderName || '').trim();
  return `#${order.orderNumber || '---'}${customerName ? ` · ${customerName}` : ''}`;
};

const matchesSearch = (order, search) => {
  const query = search.trim().toLowerCase();
  if (!query) return true;

  return [
    order.orderNumber,
    order.customerName,
    order.orderName,
    order.status,
    order.paymentMethod,
    ...(order.items || []).map((item) => item.name),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .includes(query);
};

const toDate = (value) => {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

const isSameDay = (value, day = new Date()) => {
  const date = toDate(value);
  if (!date) return false;
  return startOfDay(date).getTime() === startOfDay(day).getTime();
};

const isCancelled = (order) =>
  ['cancelado', 'cancelled', 'deleted_by_barista'].includes(order.status) || order.deletedFromBaristaView === true;

const isPaid = (order) =>
  ['pagado', 'paid'].includes(order.paymentStatus) || ['pagado', 'paid'].includes(order.status);

const isActivePendingOrder = (order) => !isCancelled(order) && !isPaid(order) && order.status !== 'entregado';

const getPaidDate = (order) => order.paidAt || order.updatedAt || order.createdAt;

const pluralizeOrder = (count) => `${count} ${count === 1 ? 'pedido activo' : 'pedidos activos'}`;

const paymentMethodLabels = paymentMethods.reduce((labels, method) => ({
  ...labels,
  [method.value]: method.label,
}), {});

const getPartialPayments = (order) =>
  Array.isArray(order.partialPayments)
    ? order.partialPayments
        .map((payment) => ({
          method: payment.method || payment.paymentMethod || 'efectivo',
          amount: Math.max(0, Math.round(Number(payment.amount || 0))),
          createdAt: payment.createdAt || '',
        }))
        .filter((payment) => payment.amount > 0)
    : [];

const getOrderTotalAmount = (order) => Math.max(0, Math.round(Number(order.totalAmount ?? order.total ?? 0)));

const getOrderPaidAmount = (order) => {
  const partialTotal = getPartialPayments(order).reduce((sum, payment) => sum + payment.amount, 0);
  return Math.max(0, Math.round(Number(order.paidAmount ?? partialTotal)));
};

const getOrderPendingAmount = (order) => {
  const total = getOrderTotalAmount(order);
  const paid = getOrderPaidAmount(order);
  return Math.max(0, Math.round(Number(order.pendingAmount ?? Math.max(0, total - paid))));
};

const getPaymentLabel = (order) => {
  if (isPaid(order) || getOrderPendingAmount(order) <= 0) return 'Pago confirmado';
  if (getPartialPayments(order).length > 0 || order.paymentStatus === 'parcial') return 'Pago parcial';
  return 'Pago pendiente';
};

const formatPartialPayment = (payment) =>
  `${paymentMethodLabels[payment.method] || payment.method || 'Pago'} ${formatPrice(payment.amount)}`;

const formatPartialSummary = (order) =>
  getPartialPayments(order).map(formatPartialPayment).join(' / ');

export default function CashierPanel() {
  const { items: orders, syncing, error } = useOrders();
  const [search, setSearch] = useState('');
  const [paymentSelection, setPaymentSelection] = useState({});
  const [updatingId, setUpdatingId] = useState('');
  const [feedback, setFeedback] = useState('');
  const [partialPaymentOrder, setPartialPaymentOrder] = useState(null);

  const pendingOrders = useMemo(
    () =>
      orders.filter((order) =>
        isActivePendingOrder(order) && matchesSearch(order, search),
      ),
    [orders, search],
  );

  const paidOrders = useMemo(
    () =>
      orders.filter((order) =>
        isPaid(order) && !isCancelled(order) && matchesSearch(order, search),
      ),
    [orders, search],
  );

  const activeOrders = useMemo(
    () => orders.filter(isActivePendingOrder),
    [orders],
  );

  const paidTodayOrders = useMemo(
    () => orders.filter((order) => isPaid(order) && !isCancelled(order) && isSameDay(getPaidDate(order))),
    [orders],
  );

  const pendingTotal = activeOrders.reduce((sum, order) => sum + getOrderPendingAmount(order), 0);
  const paidTodayTotal = paidTodayOrders.reduce((sum, order) => sum + Number(order.total || 0), 0);

  const markPaid = async (order) => {
    const paymentMethod = paymentSelection[order.id] || order.paymentMethod || 'efectivo';
    setUpdatingId(order.id);
    setFeedback('');

    try {
      await orderService.updatePayment(order.id, {
        paymentStatus: 'pagado',
        paymentMethod,
      });
      setFeedback(`Pedido ${getOrderLabel(order)} marcado como pagado.`);
    } catch (err) {
      console.error('Error marcando pedido como pagado', err);
      setFeedback(formatFirebaseWriteError(err));
    } finally {
      setUpdatingId('');
    }
  };

  const cancelOrder = async (order) => {
    if (!confirm(`Cancelar pedido ${getOrderLabel(order)}?`)) return;
    setUpdatingId(order.id);
    setFeedback('');

    try {
      await orderService.cancel(order.id);
      setFeedback(`Pedido ${getOrderLabel(order)} cancelado.`);
    } catch (err) {
      console.error('Error cancelando pedido', err);
      setFeedback(formatFirebaseWriteError(err));
    } finally {
      setUpdatingId('');
    }
  };

  const registerPartialPayment = async (order, { amount, method }) => {
    setUpdatingId(order.id);
    setFeedback('');

    try {
      await orderService.registerPartialPayment(order.id, { amount, method });
      const pendingAfterPayment = Math.max(0, getOrderPendingAmount(order) - Number(amount || 0));
      setPartialPaymentOrder(null);
      setFeedback(
        pendingAfterPayment <= 0
          ? `Pedido ${getOrderLabel(order)} pagado por completo.`
          : `Pago parcial registrado para ${getOrderLabel(order)}.`,
      );
    } catch (err) {
      console.error('Error registrando pago parcial', err);
      setFeedback(formatFirebaseWriteError(err));
    } finally {
      setUpdatingId('');
    }
  };

  return (
    <main className="cashier-page">
      <header className="cashier-header">
        <div>
          <span>Nirvana</span>
          <h1>Cajera</h1>
        </div>
        <div className="cashier-summary">
          <article>
            <span>Pedidos activos</span>
            <strong>{activeOrders.length}</strong>
            <small>Pendientes de cobro</small>
          </article>
          <article>
            <span>Pendiente de cobro</span>
            <strong>{formatPrice(pendingTotal)}</strong>
            <small>{pluralizeOrder(activeOrders.length)}</small>
          </article>
          <article>
            <span>Cobrado hoy</span>
            <strong>{formatPrice(paidTodayTotal)}</strong>
            <small>{paidTodayOrders.length} {paidTodayOrders.length === 1 ? 'pedido pagado' : 'pedidos pagados'}</small>
          </article>
        </div>
      </header>

      <section className="cashier-toolbar">
        <label className="cashier-search">
          <Search size={18} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar por número, nombre o producto"
          />
        </label>
        {syncing && (
          <div className="cashier-sync">
            <Loader2 size={17} />
            Sincronizando pedidos...
          </div>
        )}
      </section>

      {error && <section className="cashier-error">{error}</section>}
      {feedback && <section className="cashier-feedback">{feedback}</section>}

      <section className="cashier-section">
        <div className="cashier-section-title">
          <strong>Pedidos pendientes</strong>
          <span>{pendingOrders.length} pedidos</span>
        </div>

        <div className="cashier-order-list">
          {pendingOrders.map((order) => (
            <CashierOrderCard
              key={order.id}
              order={order}
              selectedMethod={paymentSelection[order.id] || order.paymentMethod || 'efectivo'}
              updating={updatingId === order.id}
              onSelectMethod={(method) => setPaymentSelection((current) => ({ ...current, [order.id]: method }))}
              onMarkPaid={() => markPaid(order)}
              onCancel={() => cancelOrder(order)}
              onOpenPartialPayment={() => setPartialPaymentOrder(order)}
            />
          ))}
          {!syncing && pendingOrders.length === 0 && (
            <div className="cashier-empty">
              <CheckCircle2 size={26} />
              No hay pedidos pendientes de pago.
            </div>
          )}
        </div>
      </section>

      {paidOrders.length > 0 && (
        <section className="cashier-section cashier-section--paid">
          <div className="cashier-section-title">
            <strong>Pagados recientes</strong>
            <span>{paidOrders.length} pedidos</span>
          </div>
          <div className="cashier-paid-list">
            {paidOrders.slice(0, 10).map((order) => (
              <article key={order.id}>
                <strong>{getOrderLabel(order)}</strong>
                <span>{order.paymentMethod || 'sin método'} · {statusLabels[order.status] || order.status}</span>
                <b>{formatPrice(order.total)}</b>
              </article>
            ))}
          </div>
        </section>
      )}

      {partialPaymentOrder && (
        <PartialPaymentModal
          order={partialPaymentOrder}
          updating={updatingId === partialPaymentOrder.id}
          onClose={() => setPartialPaymentOrder(null)}
          onSubmit={(payment) => registerPartialPayment(partialPaymentOrder, payment)}
        />
      )}
    </main>
  );
}

function CashierOrderCard({
  order,
  selectedMethod,
  updating,
  onSelectMethod,
  onMarkPaid,
  onCancel,
  onOpenPartialPayment,
}) {
  const itemCount = (order.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const paidAmount = getOrderPaidAmount(order);
  const pendingAmount = getOrderPendingAmount(order);
  const partialSummary = formatPartialSummary(order);
  const hasPartialPayments = getPartialPayments(order).length > 0 || order.paymentStatus === 'parcial';

  return (
    <article className="cashier-order-card">
      <header>
        <div>
          <span>{statusLabels[order.status] || order.status || 'Pedido'}</span>
          <h2>{getOrderLabel(order)}</h2>
          {order.takeAway && <b>Para llevar</b>}
        </div>
        <div className="cashier-order-total">
          <strong>{formatPrice(order.total)}</strong>
          <button
            className="cashier-split-button"
            type="button"
            aria-label={`Registrar pago parcial de ${getOrderLabel(order)}`}
            title="Dividir cuenta"
            onClick={onOpenPartialPayment}
            disabled={updating}
          >
            <Split size={16} />
          </button>
        </div>
      </header>

      <div className="cashier-order-meta">
        <span>{itemCount} productos</span>
        <span>{getPaymentLabel(order)}</span>
      </div>

      {hasPartialPayments && (
        <div className="cashier-partial-status">
          <strong>Abonado: {formatPrice(paidAmount)}</strong>
          <span>Saldo: {formatPrice(pendingAmount)}</span>
          {partialSummary && <small>Pagos parciales: {partialSummary}</small>}
        </div>
      )}

      <div className="cashier-items">
        {(order.items || []).map((item, index) => {
          const additionalOptions = getAdditionalOptions(item);

          return (
            <div className="cashier-item-detail" key={`${item.productId}-${index}`}>
              <span>{item.quantity}x {item.name}</span>
              <b>{formatPrice(item.subtotal)}</b>
              {additionalOptions.length > 0 && (
                <small>{additionalOptions.map(formatAdditionalOption).join(' · ')}</small>
              )}
              {item.modifiers?.length > 0 && <small>{item.modifiers.join(' · ')}</small>}
              {item.note && <small>Nota: {item.note}</small>}
            </div>
          );
        })}
      </div>

      {order.note && <p className="cashier-note">Obs: {order.note}</p>}

      <div className="cashier-methods" role="group" aria-label={`Método de pago ${getOrderLabel(order)}`}>
        {paymentMethods.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            className={selectedMethod === value ? 'is-active' : ''}
            type="button"
            aria-pressed={selectedMethod === value}
            onClick={() => onSelectMethod(value)}
            disabled={updating}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>

      <div className="cashier-actions">
        <button className="cashier-cancel" type="button" onClick={onCancel} disabled={updating}>
          <Ban size={17} />
          Cancelar
        </button>
        <button className="cashier-paid" type="button" onClick={onMarkPaid} disabled={updating}>
          {updating ? <Loader2 size={17} /> : <CheckCircle2 size={17} />}
          Marcar pagado
        </button>
      </div>
    </article>
  );
}

function PartialPaymentModal({ order, updating, onClose, onSubmit }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('efectivo');
  const [error, setError] = useState('');
  const totalAmount = getOrderTotalAmount(order);
  const pendingAmount = getOrderPendingAmount(order);
  const paidAmount = getOrderPaidAmount(order);

  const handleSubmit = (event) => {
    event.preventDefault();
    const amountValue = Math.round(Number(amount || 0));

    if (amountValue <= 0) {
      setError('Ingresá un monto mayor que 0.');
      return;
    }

    if (amountValue > pendingAmount) {
      setError('El monto no puede superar el saldo pendiente.');
      return;
    }

    setError('');
    onSubmit({ amount: amountValue, method });
  };

  return (
    <div className="cashier-modal-backdrop" role="presentation">
      <form className="cashier-partial-modal" onSubmit={handleSubmit}>
        <header>
          <div>
            <span>Dividir cuenta</span>
            <h2>{getOrderLabel(order)}</h2>
          </div>
          <button type="button" onClick={onClose} disabled={updating} aria-label="Cerrar">
            ×
          </button>
        </header>

        <div className="cashier-partial-totals">
          <div>
            <span>Total del pedido</span>
            <strong>{formatPrice(totalAmount)}</strong>
          </div>
          <div>
            <span>Ya abonado</span>
            <strong>{formatPrice(paidAmount)}</strong>
          </div>
          <div>
            <span>Saldo pendiente</span>
            <strong>{formatPrice(pendingAmount)}</strong>
          </div>
        </div>

        <label className="cashier-partial-input">
          <span>Monto a cobrar ahora</span>
          <input
            type="number"
            inputMode="numeric"
            min="1"
            max={pendingAmount}
            step="1"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
              setError('');
            }}
            placeholder="0"
            disabled={updating}
            autoFocus
          />
        </label>

        <div className="cashier-partial-methods" role="group" aria-label="Método de pago parcial">
          {paymentMethods.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              className={method === value ? 'is-active' : ''}
              type="button"
              aria-pressed={method === value}
              onClick={() => setMethod(value)}
              disabled={updating}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>

        {error && <p className="cashier-partial-error">{error}</p>}

        <footer>
          <button type="button" onClick={onClose} disabled={updating}>
            Cancelar
          </button>
          <button className="cashier-partial-submit" type="submit" disabled={updating}>
            {updating ? <Loader2 size={17} /> : <CheckCircle2 size={17} />}
            Registrar pago parcial
          </button>
        </footer>
      </form>
    </div>
  );
}
