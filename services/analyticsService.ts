import { MasteringSettings } from '../types';

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

export type FunnelStage =
  | 'landing_visit'
  | 'upload_song'
  | 'master_completed'
  | 'download_clicked'
  | 'payment_completed';

class AnalyticsService {
  private track(action: string, params?: Record<string, unknown>) {
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('event', action, params || {});
    }
  }

  trackFunnel(stage: FunnelStage, params?: Record<string, unknown>) {
    this.track(stage, params);
  }

  trackPageView(pageName: string) {
    this.track('page_view', { page_title: pageName });
    if (pageName === 'Home') {
      this.trackFunnel('landing_visit');
    }
  }

  trackFileUpload(fileSize: number, fileType: string, genre?: string) {
    const payload = {
      file_size_mb: Math.round((fileSize / (1024 * 1024)) * 100) / 100,
      file_type: fileType,
      genre: genre || 'unknown',
    };
    this.track('file_upload', payload);
    this.trackFunnel('upload_song', payload);
  }

  trackMasteringSettings(settings: MasteringSettings) {
    this.track('mastering_settings_configured', {
      genre: settings.genre,
      loudness_target: settings.loudnessTarget,
      stereo_width: settings.stereoWidth,
    });
  }

  trackMasterCompleted(trackCount: number, genre: string) {
    this.trackFunnel('master_completed', { track_count: trackCount, genre });
  }

  trackDownloadClicked(format: string, hasCredits: boolean) {
    this.trackFunnel('download_clicked', { format, has_credits: hasCredits });
  }

  trackPaymentCompleted(planId: string, currency: string, creditsAdded: number) {
    this.trackFunnel('payment_completed', {
      plan_id: planId,
      currency,
      credits_added: creditsAdded,
    });
  }

  trackError(errorType: string, errorMessage: string, page: string) {
    this.track('app_error', {
      error_type: errorType,
      error_message: errorMessage,
      page,
    });
  }
}

export const analyticsService = new AnalyticsService();
