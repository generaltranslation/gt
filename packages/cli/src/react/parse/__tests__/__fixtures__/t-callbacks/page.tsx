import { useGT } from 'gt-next';

const statusLabels = {
  shipped: (t) => t('Shipped', { $context: 'order status' }),
  pending: (t) => t('Pending', { $id: 'status.pending' }),
};

function useOrderForm() {
  return { t: useGT() };
}

export function OrderStatus({ kind }) {
  const { t } = useOrderForm();
  return statusLabels[kind](t);
}
