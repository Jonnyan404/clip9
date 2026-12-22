/**
 * 全局底部一言的「刷新」信号 —— 标准模式敲木鱼时触发，`QuoteBar` 订阅。
 *
 * 极简事件总线：本身**没有状态、不发请求**；真正是否拉取仍由 `QuoteBar`
 * 判断（当前模式的「底部一言」开关关着就不理；加载中并发请求由 load 内部拦住）。
 * 不放在 zustand store 里：这不是持久化的界面状态，只是一次动作通知。
 */
type QuoteRefreshListener = () => void;

const listeners = new Set<QuoteRefreshListener>();

export function subscribeQuoteRefresh(listener: QuoteRefreshListener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function requestQuoteRefresh(): void {
    for (const listener of listeners) {
        listener();
    }
}
