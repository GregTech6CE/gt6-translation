import { onBeforeUnmount, watch, type Ref } from 'vue';

/**
 * 观察底部哨兵元素进入视口（提前 260px 预取），实现无阻塞无限滚动加载。
 * 在无 IntersectionObserver 环境（如测试或老旧内核）下静默降级为手动点击「加载更多」。
 */
export function useInfiniteSentinel(
  sentinelRef: Ref<HTMLElement | null>,
  canLoadMore: () => boolean,
  onLoadMore: () => void,
): void {
  let observer: IntersectionObserver | null = null;

  const disconnect = () => {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  };

  watch(
    sentinelRef,
    (el) => {
      disconnect();
      if (!el || typeof IntersectionObserver === 'undefined') return;
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting) && canLoadMore()) {
            onLoadMore();
          }
        },
        { rootMargin: '260px 0px' },
      );
      observer.observe(el);
    },
    { flush: 'post', immediate: true },
  );

  onBeforeUnmount(disconnect);
}
