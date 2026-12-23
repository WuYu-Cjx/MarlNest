import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  File,
  FileArchive,
  FileCode,
  FileSpreadsheet,
  FileText,
  Film,
  Play,
  Presentation,
  X,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-react'
import { formatClock, formatFileSize, type AttachmentView } from '@shared/attachments'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui'
import { unwrap } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast'

const MAX_BUBBLE_MEDIA_HEIGHT = 320
const CODE_EXTS = new Set([
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'py',
  'java',
  'go',
  'rs',
  'c',
  'h',
  'cpp',
  'hpp',
  'cs',
  'rb',
  'php',
  'sh',
  'sql',
  'json',
  'xml',
  'yaml',
  'yml',
  'html',
  'css',
  'toml',
  'ini',
])
const SHEET_EXTS = new Set(['xlsx', 'xls', 'csv', 'tsv'])
const ARCHIVE_EXTS = new Set(['zip', 'rar', '7z', 'tar', 'gz'])
const SLIDES_EXTS = new Set(['pptx', 'ppt'])

function extOfName(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

function fileIconFor(attachment: AttachmentView): LucideIcon {
  const ext = extOfName(attachment.fileName)
  if (SHEET_EXTS.has(ext)) return FileSpreadsheet
  if (ARCHIVE_EXTS.has(ext)) return FileArchive
  if (SLIDES_EXTS.has(ext)) return Presentation
  if (CODE_EXTS.has(ext)) return FileCode
  if (attachment.mime === 'application/pdf' || ext === 'pdf' || ext === 'docx') return FileText
  return File
}

const ICON_BUTTON =
  'inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50'

function ImageCard({ attachment, onOpen }: { attachment: AttachmentView; onOpen: () => void }) {
  const { t } = useTranslation('chat')
  return (
    <button
      type="button"
      onClick={onOpen}
      title={t('attachments.lightboxTitle')}
      aria-label={`${t('attachments.lightboxTitle')}: ${attachment.fileName}`}
      className="relative block overflow-hidden rounded-xl border border-border bg-muted transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      data-image-card
      data-attachment-id={attachment.id}
    >
      <img
        src={attachment.thumbUrl ?? attachment.url}
        alt={attachment.fileName}
        className="block h-36 w-auto max-w-64 min-w-20 object-cover"
        style={{ maxHeight: MAX_BUBBLE_MEDIA_HEIGHT }}
        loading="lazy"
        decoding="async"
        draggable={false}
      />
      <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2 pt-4 pb-1 text-start text-caption text-white">
        <bdi>{attachment.fileName}</bdi>
      </span>
    </button>
  )
}

function VideoCard({ attachment }: { attachment: AttachmentView }) {
  const { t } = useTranslation('chat')
  const [playing, setPlaying] = useState(false)

  if (playing) {
    return (
      <div
        className="w-[min(100%,320px)] overflow-hidden rounded-xl border border-border bg-black"
        data-video-player-wrap
        data-attachment-id={attachment.id}
      >
        <video
          src={attachment.url}
          poster={attachment.thumbUrl ?? attachment.frames[0]?.url ?? undefined}
          controls
          preload="metadata"
          className="block max-h-80 w-full"
          data-video-player
        />
      </div>
    )
  }

  const poster = attachment.thumbUrl ?? attachment.frames[0]?.url ?? null
  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      aria-label={`${t('attachments.playVideo')}: ${attachment.fileName}`}
      title={t('attachments.playVideo')}
      className="relative flex h-36 w-64 items-center justify-center overflow-hidden rounded-xl border border-border bg-black text-white transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      data-video-card
      data-attachment-id={attachment.id}
    >
      {poster ? (
        <img
          src={poster}
          alt={attachment.fileName}
          className="absolute inset-0 size-full object-cover opacity-90"
          loading="lazy"
          decoding="async"
          draggable={false}
        />
      ) : (
        <Film size={28} strokeWidth={1.5} className="text-white/70" aria-hidden="true" />
      )}
      <span className="relative flex size-10 items-center justify-center rounded-full bg-black/60 backdrop-blur-sm">
        <Play size={18} strokeWidth={2} fill="currentColor" aria-hidden="true" />
      </span>
      {attachment.durationMs > 0 ? (
        <span
          className="absolute end-1.5 bottom-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-caption text-white tabular-nums"
          data-video-duration
        >
          {formatClock(attachment.durationMs)}
        </span>
      ) : null}
    </button>
  )
}

function FileCard({ attachment }: { attachment: AttachmentView }) {
  const { t } = useTranslation('chat')
  const Icon = fileIconFor(attachment)

  const openFile = async (): Promise<void> => {
    const bridge = window.marl?.attachments
    if (!bridge) return
    try {
      await unwrap(bridge.open(attachment.id))
    } catch {
      toast({ title: t('attachments.openFailed'), variant: 'error' })
    }
  }

  const saveFile = async (): Promise<void> => {
    const bridge = window.marl?.attachments
    if (!bridge) return
    try {
      const result = await unwrap(bridge.save(attachment.id))
      if (result.saved) toast({ title: t('attachments.saved'), variant: 'success' })
    } catch {
      toast({ title: t('attachments.saveFailed'), variant: 'error' })
    }
  }

  let note: string | null = null
  if (attachment.extractStatus === 'empty') note = t('attachments.scannedHint')
  else if (attachment.extractStatus === 'truncated') {
    note = t('attachments.truncatedNote', { count: attachment.extractNote || '?' })
  }

  return (
    <div
      className="flex w-64 max-w-full items-center gap-2.5 rounded-xl border border-border bg-card px-2.5 py-2 text-card-foreground shadow-sm"
      data-file-card
      data-attachment-id={attachment.id}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className="truncate text-footnote font-medium text-foreground"
          title={attachment.fileName}
        >
          <bdi>{attachment.fileName}</bdi>
        </span>
        <span className="text-caption text-muted-foreground tabular-nums">
          {formatFileSize(attachment.sizeBytes)}
        </span>
        {note ? (
          <span className="text-caption text-warning" data-file-note>
            {note}
          </span>
        ) : null}
      </span>
      <span className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          className={ICON_BUTTON}
          onClick={() => void openFile()}
          aria-label={`${t('attachments.open')}: ${attachment.fileName}`}
          title={t('attachments.open')}
          data-file-open
        >
          <ExternalLink size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={ICON_BUTTON}
          onClick={() => void saveFile()}
          aria-label={`${t('attachments.save')}: ${attachment.fileName}`}
          title={t('attachments.save')}
          data-file-save
        >
          <Download size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </span>
    </div>
  )
}

function ImageLightbox({
  images,
  index,
  onIndexChange,
  onClose,
}: {
  images: AttachmentView[]
  index: number | null
  onIndexChange: (next: number) => void
  onClose: () => void
}) {
  const { t } = useTranslation('chat')
  const [zoom, setZoom] = useState(false)
  const open = index !== null && index >= 0 && index < images.length
  const current = open ? images[index] : null
  const count = images.length

  useEffect(() => {
    setZoom(false)
  }, [index])

  const goPrev = useCallback(() => {
    if (count <= 1 || index === null) return
    onIndexChange((index - 1 + count) % count)
  }, [count, index, onIndexChange])

  const goNext = useCallback(() => {
    if (count <= 1 || index === null) return
    onIndexChange((index + 1) % count)
  }, [count, index, onIndexChange])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        goPrev()
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        goNext()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, goPrev, goNext])

  const save = async (): Promise<void> => {
    const bridge = window.marl?.attachments
    if (!bridge || !current) return
    try {
      const result = await unwrap(bridge.save(current.id))
      if (result.saved) toast({ title: t('attachments.saved'), variant: 'success' })
    } catch {
      toast({ title: t('attachments.saveFailed'), variant: 'error' })
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      {current && index !== null ? (
        <DialogContent
          showClose={false}
          data-lightbox
          data-lightbox-index={index}
          data-lightbox-zoom={zoom ? '2' : '1'}
          className="w-[min(96vw,1100px)] max-w-none gap-3 border-white/10 bg-black/95 p-3 text-white sm:p-4"
        >
          <div className="flex items-center gap-2">
            <DialogTitle className="min-w-0 flex-1 truncate text-footnote font-medium text-white/90">
              <bdi>{current.fileName}</bdi>
            </DialogTitle>
            {count > 1 ? (
              <span
                className="shrink-0 text-caption text-white/60 tabular-nums"
                data-lightbox-counter
              >
                {index + 1} / {count}
              </span>
            ) : null}
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((value) => !value)}
                aria-label={zoom ? t('attachments.zoomOut') : t('attachments.zoomIn')}
                title={zoom ? t('attachments.zoomOut') : t('attachments.zoomIn')}
                data-lightbox-zoom-toggle
                className="inline-flex size-8 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                {zoom ? (
                  <ZoomOut size={16} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <ZoomIn size={16} strokeWidth={1.5} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void save()}
                aria-label={t('attachments.download')}
                title={t('attachments.download')}
                data-lightbox-download
                className="inline-flex size-8 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <Download size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('attachments.close')}
                title={t('attachments.close')}
                data-lightbox-close
                className="inline-flex size-8 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="relative flex min-h-[50vh] max-h-[72vh] items-center justify-center overflow-auto rounded-xl bg-black">
            <img
              src={current.url}
              alt={current.fileName}
              draggable={false}
              onClick={() => setZoom((value) => !value)}
              data-lightbox-image
              className={cn(
                'block max-h-[72vh] max-w-full object-contain transition-transform duration-150 select-none',
                zoom ? 'cursor-zoom-out' : 'cursor-zoom-in',
              )}
              style={{ transform: zoom ? 'scale(1.75)' : 'scale(1)' }}
            />
            {count > 1 ? (
              <>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label={t('attachments.prev')}
                  title={t('attachments.prev')}
                  data-lightbox-prev
                  className="absolute start-2 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label={t('attachments.next')}
                  title={t('attachments.next')}
                  data-lightbox-next
                  className="absolute end-2 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </>
            ) : null}
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

export interface MessageAttachmentsProps {
  attachments: AttachmentView[]
  className?: string
}

/** Attachment cards inside a chat bubble (S29/S31): images + lightbox, video, files. */
export function MessageAttachments({ attachments, className }: MessageAttachmentsProps) {
  const images = attachments.filter((attachment) => attachment.kind === 'image')
  const [lightboxId, setLightboxId] = useState<string | null>(null)
  if (attachments.length === 0) return null
  const lightboxIndex = lightboxId ? images.findIndex((image) => image.id === lightboxId) : -1

  return (
    <>
      <div className={cn('flex flex-wrap gap-2', className)} data-message-attachments>
        {attachments.map((attachment) => {
          if (attachment.kind === 'image') {
            return (
              <ImageCard
                key={attachment.id}
                attachment={attachment}
                onOpen={() => setLightboxId(attachment.id)}
              />
            )
          }
          if (attachment.kind === 'video') {
            return <VideoCard key={attachment.id} attachment={attachment} />
          }
          return <FileCard key={attachment.id} attachment={attachment} />
        })}
      </div>
      <ImageLightbox
        images={images}
        index={lightboxIndex >= 0 ? lightboxIndex : null}
        onIndexChange={(next) => setLightboxId(images[next]?.id ?? null)}
        onClose={() => setLightboxId(null)}
      />
    </>
  )
}
