import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { Sidebar, type SidebarProps } from './Sidebar'
import {
  NAV_MAX_WIDTH,
  NAV_RAIL_WIDTH,
  useSidebarResize,
} from './useSidebarResize'

type ResizableSidebarProps = Omit<
  SidebarProps,
  'collapsed' | 'width' | 'resizing'
>

export function ResizableSidebar(props: ResizableSidebarProps) {
  const { t } = useI18n()
  const {
    collapsed,
    isResizing,
    renderedWidth,
    sidebarRef,
    onPointerDown,
    onKeyDown,
    onDoubleClick,
    expand,
  } = useSidebarResize()

  const interactive = isResizing

  return (
    <div className="safe-sidebar hidden shrink-0 md:sticky md:flex">
      <Sidebar
        {...props}
        asideRef={sidebarRef}
        collapsed={collapsed}
        width={renderedWidth}
        resizing={isResizing}
        onExpand={expand}
      />

      <div
        role="separator"
        aria-label={t('app.nav.resize')}
        aria-orientation="vertical"
        aria-valuemin={NAV_RAIL_WIDTH}
        aria-valuemax={NAV_MAX_WIDTH}
        aria-valuenow={renderedWidth}
        aria-valuetext={
          collapsed
            ? t('app.nav.collapsed')
            : t('app.nav.widthValue', { width: renderedWidth })
        }
        title={t('app.nav.resizeHint')}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
        onDoubleClick={onDoubleClick}
        className="group relative flex w-3 shrink-0 cursor-col-resize touch-none items-center justify-center self-stretch focus-visible:bg-teal-100 focus-visible:outline-none"
      >
        <span
          aria-hidden="true"
          className={cn(
            'absolute inset-y-0 w-px transition-colors',
            interactive
              ? 'bg-teal-500'
              : 'bg-border-subtle group-hover:bg-teal-500 group-focus-visible:bg-teal-500',
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            'relative h-10 w-1 rounded-pill transition-colors',
            interactive
              ? 'bg-teal-500'
              : 'bg-slate-300 group-hover:bg-teal-500 group-focus-visible:bg-teal-500',
          )}
        />
      </div>
    </div>
  )
}
