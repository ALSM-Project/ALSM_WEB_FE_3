import { NativeSelect } from '@/shared/ui/NativeSelect';
import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Video,
  Calendar,
  Clock,
  ExternalLink,
  CheckCircle2,
  RefreshCw,
  Search,
  Plus,
  Copy,
  Check,
  FolderGit2,
  RotateCcw,
  X,
  SlidersHorizontal,
  AlertCircle,
  Lock,
} from 'lucide-react';
import { Button, Modal } from '@/shared/ui';
import { useAuth } from '@/app/providers';
import { useWorkspace } from '@/context/WorkspaceContext';
import { meetingRequestsApi } from '../api/meeting-requests.api';
import type {
  MeetingRequest,
  MeetingRequestStatus,
  ConsultationType,
  ConsultationTypeConfig,
} from '../types/meeting';
import { projectService } from '@/features/projects/services/project.service';
import type { Project } from '@/features/projects/types/project';

type FetchErrorType = 'NONE' | 'NETWORK' | 'ACCESS_DENIED';

const CONSULTATION_TYPE_LABELS: Record<ConsultationType, string> = {
  LEGACY_MODERNIZATION: 'Project Kickoff',
  CUSTOM_REQUIREMENTS: 'Progress Review',
  TECHNICAL: 'Technical Clarification',
  ENTERPRISE_ARCHITECTURE: 'Deliverable Review',
  CONTRACT_PACKAGE: 'Contract Consultation',
  SALES_SERVICE: 'General Consultation',
};

const classifyApiError = (err: any): FetchErrorType => {
  const status = err?.status ?? err?.response?.status;
  const message = String(err?.message || '').toLowerCase();
  if (
    status === 401 ||
    status === 403 ||
    message.includes('forbidden') ||
    message.includes('access denied') ||
    message.includes('permission')
  ) {
    return 'ACCESS_DENIED';
  }
  return 'NETWORK';
};

const isConfirmedStatus = (status: MeetingRequestStatus) =>
  status === 'CONFIRMED' || status === 'SCHEDULED' || status === 'IN_PROGRESS';

const isPendingStatus = (status: MeetingRequestStatus) =>
  status === 'NEW_REQUEST' || status === 'PENDING_SCHEDULING' || status === 'RESCHEDULE_REQUESTED';

const isFutureOrActive = (meeting: MeetingRequest) => {
  if (!meeting.scheduling?.scheduledStartTime) return true;
  return new Date(meeting.scheduling.scheduledStartTime).getTime() >= Date.now() - 3600000;
};

export const MeetingsPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { organization } = useWorkspace();

  // Data states
  const [meetings, setMeetings] = useState<MeetingRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<FetchErrorType>('NONE');
  const [consultationTypes, setConsultationTypes] = useState<ConsultationTypeConfig[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);

  // Filter States
  const [statusTab, setStatusTab] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [showFiltersMenu, setShowFiltersMenu] = useState(false);
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [selectedProject, setSelectedProject] = useState<string>('ALL');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [sortBy, setSortBy] = useState<'newest' | 'upcoming'>('newest');

  // Modal States
  const [selectedMeeting, setSelectedMeeting] = useState<MeetingRequest | null>(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [showRescheduleModal, setShowRescheduleModal] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [actionSuccessMsg, setActionSuccessMsg] = useState<string | null>(null);
  const [actionErrorMsg, setActionErrorMsg] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [rescheduleForm, setRescheduleForm] = useState({
    scheduledStartTime: '',
    scheduledEndTime: '',
    reason: '',
  });
  const [cancelReason, setCancelReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const userRole = (user?.role || '').toUpperCase();
  const isViewer = userRole === 'VIEWER';

  // Load metadata
  useEffect(() => {
    meetingRequestsApi
      .getConsultationTypes()
      .then((data) => {
        if (Array.isArray(data)) setConsultationTypes(data);
      })
      .catch((err) => console.warn('Failed to load consultation types:', err));

    projectService
      .getProjects()
      .then((data) => {
        if (Array.isArray(data)) setProjects(data);
      })
      .catch((err) => console.warn('Failed to load projects:', err));
  }, [organization?.id]);

  // Fetch all organization meetings (limit 100 so metrics and tabs stay consistent without double counting)
  const fetchMeetings = async () => {
    try {
      setLoading(true);
      setFetchError('NONE');
      const res = await meetingRequestsApi.listMeetingRequests({
        organizationId: organization?.id,
        limit: 100,
      });

      if (res && Array.isArray(res.items)) {
        setMeetings(res.items);
      } else {
        setMeetings([]);
      }
    } catch (err) {
      console.error('Failed to load meeting requests:', err);
      setFetchError(classifyApiError(err));
      setMeetings([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMeetings();
  }, [organization?.id]);

  // Summary metrics (3 compact, mutually exclusive metrics)
  const upcomingCount = useMemo(
    () => meetings.filter((m) => isConfirmedStatus(m.status) && isFutureOrActive(m)).length,
    [meetings],
  );
  const pendingCount = useMemo(
    () => meetings.filter((m) => isPendingStatus(m.status)).length,
    [meetings],
  );
  const completedCount = useMemo(
    () => meetings.filter((m) => m.status === 'COMPLETED').length,
    [meetings],
  );
  const confirmedCount = useMemo(
    () => meetings.filter((m) => isConfirmedStatus(m.status)).length,
    [meetings],
  );
  const cancelledCount = useMemo(
    () => meetings.filter((m) => m.status === 'CANCELLED' || m.status === 'NO_SHOW').length,
    [meetings],
  );

  // Next Scheduled Meeting (earliest confirmed future meeting)
  const nextScheduledMeeting = useMemo(() => {
    const futureConfirmed = meetings
      .filter(
        (m) =>
          isConfirmedStatus(m.status) &&
          Boolean(m.scheduling?.scheduledStartTime) &&
          new Date(m.scheduling.scheduledStartTime!).getTime() >= Date.now() - 3600000,
      )
      .sort(
        (a, b) =>
          new Date(a.scheduling.scheduledStartTime!).getTime() -
          new Date(b.scheduling.scheduledStartTime!).getTime(),
      );
    return futureConfirmed[0] || null;
  }, [meetings]);

  // Filtered & sorted Meeting History
  const displayMeetings = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    const result = meetings.filter((m) => {
      if (statusTab === 'UPCOMING') {
        if (!isConfirmedStatus(m.status) || !isFutureOrActive(m)) return false;
      } else if (statusTab === 'PENDING') {
        if (!isPendingStatus(m.status)) return false;
      } else if (statusTab === 'CONFIRMED') {
        if (!isConfirmedStatus(m.status)) return false;
      } else if (statusTab === 'COMPLETED') {
        if (m.status !== 'COMPLETED') return false;
      } else if (statusTab === 'CANCELLED') {
        if (m.status !== 'CANCELLED' && m.status !== 'NO_SHOW') return false;
      }

      if (selectedType !== 'ALL' && m.consultationType !== selectedType) return false;
      if (selectedProject !== 'ALL' && m.requirements?.projectId !== selectedProject) return false;

      if (startDate) {
        const refDate = new Date(m.scheduling?.scheduledStartTime || m.createdAt);
        if (refDate < new Date(startDate)) return false;
      }
      if (endDate) {
        const refDate = new Date(m.scheduling?.scheduledStartTime || m.createdAt);
        const endBound = new Date(endDate);
        endBound.setHours(23, 59, 59, 999);
        if (refDate > endBound) return false;
      }

      if (query) {
        const haystack = [
          m.topic,
          m.requestId,
          m.requirements?.projectName,
          m.assignment?.assignedSalesName,
          m.consultationType,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      return true;
    });

    if (sortBy === 'upcoming') {
      result.sort((a, b) => {
        const timeA = new Date(a.scheduling?.scheduledStartTime || a.scheduling?.requestedDate || a.createdAt).getTime();
        const timeB = new Date(b.scheduling?.scheduledStartTime || b.scheduling?.requestedDate || b.createdAt).getTime();
        return timeA - timeB;
      });
    } else {
      result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    return result;
  }, [meetings, statusTab, selectedType, selectedProject, startDate, endDate, searchTerm, sortBy]);

  const handleRescheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMeeting || !rescheduleForm.reason.trim()) return;

    try {
      setSubmitting(true);
      setActionErrorMsg(null);
      await meetingRequestsApi.rescheduleMeeting(
        selectedMeeting.id || (selectedMeeting as any)._id,
        {
          scheduledStartTime: rescheduleForm.scheduledStartTime,
          scheduledEndTime: rescheduleForm.scheduledEndTime,
          reason: rescheduleForm.reason.trim(),
        },
      );

      setShowRescheduleModal(false);
      setSelectedMeeting(null);
      setActionSuccessMsg('Reschedule request submitted for ALSM review.');
      setTimeout(() => setActionSuccessMsg(null), 5000);
      fetchMeetings();
    } catch (err: any) {
      console.error('Failed to reschedule meeting:', err);
      setActionErrorMsg(err?.message || 'Unable to submit reschedule request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMeeting || !cancelReason.trim()) return;

    try {
      setSubmitting(true);
      setActionErrorMsg(null);
      await meetingRequestsApi.cancelMeeting(
        selectedMeeting.id || (selectedMeeting as any)._id,
        cancelReason.trim(),
      );

      setShowCancelModal(false);
      setSelectedMeeting(null);
      setCancelReason('');
      setActionSuccessMsg('Meeting request cancelled.');
      setTimeout(() => setActionSuccessMsg(null), 5000);
      fetchMeetings();
    } catch (err: any) {
      console.error('Failed to cancel meeting:', err);
      setActionErrorMsg(err?.message || 'Unable to cancel meeting request.');
    } finally {
      setSubmitting(false);
    }
  };

  const renderStatusBadge = (status: MeetingRequestStatus) => {
    switch (status) {
      case 'CONFIRMED':
      case 'SCHEDULED':
        return (
          <span className="inline-flex items-center space-x-1 text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#E3FCEF] text-[#006644]">
            <CheckCircle2 className="w-3 h-3 text-[#36B37E]" />
            <span>Confirmed</span>
          </span>
        );
      case 'IN_PROGRESS':
        return (
          <span className="inline-flex items-center space-x-1 text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#DEEBFF] text-[#0747A6]">
            <span>In Progress</span>
          </span>
        );
      case 'NEW_REQUEST':
      case 'PENDING_SCHEDULING':
        return (
          <span className="inline-flex items-center space-x-1 text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#FFF0B3] text-[#172B4D]">
            <Clock className="w-3 h-3 text-[#FF8B00]" />
            <span>Pending</span>
          </span>
        );
      case 'RESCHEDULE_REQUESTED':
        return (
          <span className="inline-flex items-center space-x-1 text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#FFEBE6] text-[#BF2600]">
            <RotateCcw className="w-3 h-3 text-[#FF5630]" />
            <span>Reschedule Requested</span>
          </span>
        );
      case 'COMPLETED':
        return (
          <span className="inline-flex items-center space-x-1 text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#EAE6FF] text-[#403294]">
            <Check className="w-3 h-3 text-[#6554C0]" />
            <span>Completed</span>
          </span>
        );
      case 'CANCELLED':
      case 'NO_SHOW':
        return (
          <span className="inline-flex items-center space-x-1 text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#F4F5F7] text-[#42526E]">
            <X className="w-3 h-3 text-[#42526E]" />
            <span>Cancelled</span>
          </span>
        );
      default:
        return (
          <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-700">
            {status}
          </span>
        );
    }
  };

  const formatMeetingDate = (meeting: MeetingRequest) => {
    if (meeting.scheduling?.scheduledStartTime) {
      const start = new Date(meeting.scheduling.scheduledStartTime);
      const end = meeting.scheduling.scheduledEndTime ? new Date(meeting.scheduling.scheduledEndTime) : null;
      return {
        dateStr: start.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
        timeStr: `${start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${
          end ? ` - ${end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''
        }`,
      };
    }
    if (meeting.scheduling?.requestedDate) {
      return {
        dateStr: meeting.scheduling.requestedDate,
        timeStr: meeting.scheduling.requestedTime || 'Preferred slot',
      };
    }
    return {
      dateStr: new Date(meeting.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      timeStr: 'Pending schedule',
    };
  };

  const getTypeLabel = (type?: ConsultationType) => {
    if (!type) return 'General Consultation';
    const fromConfig = consultationTypes.find((t) => t.key === type)?.label;
    return fromConfig || CONSULTATION_TYPE_LABELS[type] || type;
  };

  const handleCopyLink = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const activeExtraFilterCount =
    (selectedType !== 'ALL' ? 1 : 0) +
    (selectedProject !== 'ALL' ? 1 : 0) +
    (startDate || endDate ? 1 : 0);

  const hasAnyFilter = Boolean(searchTerm.trim()) || statusTab !== 'ALL' || activeExtraFilterCount > 0;

  return (
    <div className="w-full space-y-5 min-w-0">
      {/* Page Header */}
      <div className="bg-white border border-[#D9E2EC] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#091E42] tracking-tight">
            Meetings &amp; Consultations
          </h1>
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          <Button
            variant="secondary"
            onClick={fetchMeetings}
            disabled={loading}
            className="text-xs flex items-center space-x-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>

          {!isViewer && (
            <Button
              variant="primary"
              onClick={() => navigate('/meeting-requests/new')}
              className="text-xs flex items-center space-x-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Request Meeting</span>
            </Button>
          )}
        </div>
      </div>

      {/* Action Banners */}
      {actionSuccessMsg && (
        <div className="p-3.5 bg-[#E3FCEF] border border-[#ABF5D1] rounded-xl flex items-center justify-between text-xs text-[#006644] font-medium">
          <div className="flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 text-[#36B37E] shrink-0" />
            <span>{actionSuccessMsg}</span>
          </div>
          <button type="button" onClick={() => setActionSuccessMsg(null)} className="text-[#006644]">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {actionErrorMsg && (
        <div className="p-3.5 bg-[#FFEBE6] border border-[#FFBDAD] rounded-xl flex items-center justify-between text-xs text-[#BF2600] font-medium">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 text-[#FF5630] shrink-0" />
            <span>{actionErrorMsg}</span>
          </div>
          <button type="button" onClick={() => setActionErrorMsg(null)} className="text-[#BF2600]">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Summary: 3 Compact Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => setStatusTab('UPCOMING')}
          className={`p-4 rounded-xl border text-left transition-colors cursor-pointer bg-white ${
            statusTab === 'UPCOMING' ? 'border-[#244A70] ring-1 ring-[#244A70]' : 'border-[#D9E2EC] hover:border-[#B3D4FF]'
          }`}
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#244A70]">
            Upcoming Meetings
          </span>
          <div className="text-2xl font-bold text-[#091E42] mt-1">{upcomingCount}</div>
          <span className="text-[11px] text-[#42526E] block mt-0.5">
            Confirmed future sessions
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStatusTab('PENDING')}
          className={`p-4 rounded-xl border text-left transition-colors cursor-pointer bg-white ${
            statusTab === 'PENDING' ? 'border-[#FF8B00] ring-1 ring-[#FF8B00]' : 'border-[#D9E2EC] hover:border-[#FFE380]'
          }`}
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
            Pending Requests
          </span>
          <div className="text-2xl font-bold text-[#091E42] mt-1">{pendingCount}</div>
          <span className="text-[11px] text-[#42526E] block mt-0.5">
            Awaiting ALSM confirmation
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStatusTab('COMPLETED')}
          className={`p-4 rounded-xl border text-left transition-colors cursor-pointer bg-white ${
            statusTab === 'COMPLETED' ? 'border-[#36B37E] ring-1 ring-[#36B37E]' : 'border-[#D9E2EC] hover:border-[#ABF5D1]'
          }`}
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#006644]">
            Completed Meetings
          </span>
          <div className="text-2xl font-bold text-[#091E42] mt-1">{completedCount}</div>
          <span className="text-[11px] text-[#42526E] block mt-0.5">
            Conducted consultations
          </span>
        </button>
      </div>

      {/* Next Scheduled Meeting */}
      <div className="bg-white border border-[#D9E2EC] rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#091E42]">
            Next Scheduled Meeting
          </h2>
          {nextScheduledMeeting && renderStatusBadge(nextScheduledMeeting.status)}
        </div>

        {nextScheduledMeeting ? (
          (() => {
            const { dateStr, timeStr } = formatMeetingDate(nextScheduledMeeting);
            return (
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center flex-wrap gap-2">
                    <h3 className="text-sm font-bold text-[#091E42]">
                      {nextScheduledMeeting.topic}
                    </h3>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#EAE6FF] text-[#403294]">
                      {getTypeLabel(nextScheduledMeeting.consultationType)}
                    </span>
                    {nextScheduledMeeting.requirements?.projectName && (
                      <span className="inline-flex items-center space-x-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-[#E8F1FF] text-[#244A70]">
                        <FolderGit2 className="w-3 h-3" />
                        <span>{nextScheduledMeeting.requirements.projectName}</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[#42526E]">
                    <span>
                      <strong className="text-[#091E42]">Date:</strong> {dateStr}
                    </span>
                    <span>
                      <strong className="text-[#091E42]">Time:</strong> {timeStr} (
                      {nextScheduledMeeting.scheduling?.timezone || 'UTC'})
                    </span>
                    <span>
                      <strong className="text-[#091E42]">Organizer:</strong>{' '}
                      {nextScheduledMeeting.assignment?.assignedSalesName || 'ALSM Modernization Team'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center space-x-2 shrink-0">
                  {!isViewer && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSelectedMeeting(nextScheduledMeeting);
                        setRescheduleForm({
                          scheduledStartTime: nextScheduledMeeting.scheduling?.scheduledStartTime || '',
                          scheduledEndTime: nextScheduledMeeting.scheduling?.scheduledEndTime || '',
                          reason: '',
                        });
                        setShowRescheduleModal(true);
                      }}
                      className="text-xs"
                    >
                      Request Reschedule
                    </Button>
                  )}

                  {nextScheduledMeeting.scheduling?.meetingUrl && (
                    <Button
                      variant="primary"
                      onClick={() =>
                        window.open(
                          nextScheduledMeeting.scheduling.meetingUrl,
                          '_blank',
                          'noopener,noreferrer',
                        )
                      }
                      className="text-xs flex items-center space-x-1.5"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>Join Meeting</span>
                      <ExternalLink className="w-3 h-3" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })()
        ) : (
          <div className="py-3 text-xs text-[#42526E] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              No confirmed upcoming meeting is scheduled at this time.
            </span>
            {!isViewer && (
              <button
                type="button"
                onClick={() => navigate('/meeting-requests/new')}
                className="text-xs font-semibold text-link hover:underline text-left cursor-pointer"
              >
                Request a consultation
              </button>
            )}
          </div>
        )}
      </div>

      {/* Meeting History Section */}
      <div className="bg-white border border-[#D9E2EC] rounded-xl overflow-hidden">
        {/* Status Tabs + Search + Compact Filter Menu */}
        <div className="p-4 border-b border-[#D9E2EC] space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Status Tabs */}
            <div className="flex items-center space-x-1 overflow-x-auto text-xs font-semibold text-[#42526E]">
              {[
                { key: 'ALL', label: 'All', count: meetings.length },
                { key: 'UPCOMING', label: 'Upcoming', count: upcomingCount },
                { key: 'PENDING', label: 'Pending', count: pendingCount },
                { key: 'CONFIRMED', label: 'Confirmed', count: confirmedCount },
                { key: 'COMPLETED', label: 'Completed', count: completedCount },
                { key: 'CANCELLED', label: 'Cancelled', count: cancelledCount },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusTab(tab.key)}
                  className={`px-3 py-1.5 rounded-md transition-colors flex items-center space-x-1.5 whitespace-nowrap cursor-pointer ${
                    statusTab === tab.key
                      ? 'bg-primary text-white'
                      : 'bg-[#F4F5F7] text-[#42526E] hover:bg-[#EBECF0]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                      statusTab === tab.key
                        ? 'bg-white/20 text-white'
                        : 'bg-white text-[#6B778C]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>

            {/* Search & Compact Filters Toggle */}
            <div className="flex items-center space-x-2">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-[#6B778C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search meetings..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full h-8 pl-9 pr-3 text-xs bg-[#F8FAFC] border border-[#DFE3E8] rounded-lg focus:outline-none focus:border-focus text-[#091E42] placeholder-slate-600"
                />
              </div>

              <Button
                variant="secondary"
                onClick={() => setShowFiltersMenu((v) => !v)}
                className="text-xs flex items-center space-x-1.5 h-8"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Filters{activeExtraFilterCount > 0 ? ` (${activeExtraFilterCount})` : ''}</span>
              </Button>
            </div>
          </div>

          {/* Collapsible Compact Filter Panel */}
          {showFiltersMenu && (
            <div className="pt-3 border-t border-[#F0F4F8] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6B778C] mb-1">
                  Meeting Type
                </label>
                <NativeSelect
                  value={selectedType}
                  onChange={(e) => setSelectedType(e.target.value)}
                  wrapperClassName="block w-full"
                  className="h-8 px-2.5 bg-[#F8FAFC] border border-[#DFE3E8] rounded-lg text-[#091E42]"
                >
                  <option value="ALL">All Types</option>
                  {(consultationTypes.length > 0
                    ? consultationTypes.map((t) => ({ key: t.key, label: t.label }))
                    : Object.entries(CONSULTATION_TYPE_LABELS).map(([key, label]) => ({
                        key,
                        label,
                      }))
                  ).map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6B778C] mb-1">
                  Related Project
                </label>
                <NativeSelect
                  value={selectedProject}
                  onChange={(e) => setSelectedProject(e.target.value)}
                  wrapperClassName="block w-full"
                  className="h-8 px-2.5 bg-[#F8FAFC] border border-[#DFE3E8] rounded-lg text-[#091E42]"
                >
                  <option value="ALL">All Projects</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6B778C] mb-1">
                  Date Range
                </label>
                <div className="flex items-center space-x-1.5">
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full h-8 px-2 bg-[#F8FAFC] border border-[#DFE3E8] rounded-lg text-[#091E42]"
                  />
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full h-8 px-2 bg-[#F8FAFC] border border-[#DFE3E8] rounded-lg text-[#091E42]"
                  />
                </div>
              </div>

              <div className="flex items-end space-x-2">
                <div className="flex-1">
                  <label className="block text-[10px] font-bold uppercase text-[#6B778C] mb-1">
                    Sort Order
                  </label>
                  <NativeSelect
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'newest' | 'upcoming')}
                    wrapperClassName="block w-full"
                    className="h-8 px-2.5 bg-[#F8FAFC] border border-[#DFE3E8] rounded-lg text-[#091E42]"
                  >
                    <option value="newest">Newest Created</option>
                    <option value="upcoming">Scheduled Date</option>
                  </NativeSelect>
                </div>
                {activeExtraFilterCount > 0 && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSelectedType('ALL');
                      setSelectedProject('ALL');
                      setStartDate('');
                      setEndDate('');
                    }}
                    className="h-8 text-xs"
                  >
                    Reset
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Meeting History Table / States */}
        {loading ? (
          <div className="p-12 text-center text-xs text-[#6B778C]">
            <RefreshCw className="w-5 h-5 mx-auto mb-2 animate-spin text-[#244A70]" />
            Loading meetings...
          </div>
        ) : fetchError === 'ACCESS_DENIED' ? (
          <div className="p-12 text-center space-y-2">
            <Lock className="w-8 h-8 text-[#FF5630] mx-auto" />
            <h3 className="font-bold text-sm text-[#091E42]">Access denied</h3>
            <p className="text-xs text-[#42526E]">
              Your account does not have permission to view meeting requests for this organization.
            </p>
          </div>
        ) : fetchError === 'NETWORK' ? (
          <div className="p-12 text-center space-y-2.5">
            <AlertCircle className="w-8 h-8 text-[#FF5630] mx-auto" />
            <h3 className="font-bold text-sm text-[#091E42]">Unable to load meetings</h3>
            <p className="text-xs text-[#42526E]">
              A network or server error occurred while loading your consultation schedule.
            </p>
            <Button variant="secondary" onClick={fetchMeetings} className="text-xs">
              Retry
            </Button>
          </div>
        ) : displayMeetings.length === 0 ? (
          <div className="p-12 text-center space-y-2.5">
            <Calendar className="w-8 h-8 text-[#6B778C] mx-auto" />
            <h3 className="font-bold text-sm text-[#091E42]">
              {hasAnyFilter ? 'No meetings matching filters' : 'No Meeting Requests Found'}
            </h3>
            <p className="text-xs text-[#42526E] max-w-sm mx-auto">
              {hasAnyFilter
                ? 'Try clearing your search or status filter to view all consultations.'
                : 'Submit a meeting request to coordinate kickoff, progress, or technical reviews with your ALSM team.'}
            </p>
            {hasAnyFilter ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearchTerm('');
                  setStatusTab('ALL');
                  setSelectedType('ALL');
                  setSelectedProject('ALL');
                  setStartDate('');
                  setEndDate('');
                }}
                className="text-xs"
              >
                Clear Filters
              </Button>
            ) : (
              !isViewer && (
                <Button
                  variant="primary"
                  onClick={() => navigate('/meeting-requests/new')}
                  className="text-xs inline-flex items-center space-x-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Request Meeting</span>
                </Button>
              )
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#D9E2EC] text-[11px] font-bold uppercase tracking-wider text-[#42526E]">
                  <th className="py-3 px-4">Meeting Title</th>
                  <th className="py-3 px-4">Related Project</th>
                  <th className="py-3 px-4">Organizer</th>
                  <th className="py-3 px-4">Scheduled Date &amp; Time</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EAF0]">
                {displayMeetings.map((meeting) => {
                  const { dateStr, timeStr } = formatMeetingDate(meeting);
                  const isConfirmed = isConfirmedStatus(meeting.status);
                  const isPending = isPendingStatus(meeting.status);
                  const hasMeetUrl = Boolean(meeting.scheduling?.meetingUrl);

                  return (
                    <tr
                      key={meeting.id || (meeting as any)._id}
                      className="hover:bg-[#F8FAFC] transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#091E42]">{meeting.topic}</div>
                        <div className="text-xs text-[#42526E]">
                          {getTypeLabel(meeting.consultationType)}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-[#42526E]">
                        {meeting.requirements?.projectName || 'Account-level'}
                      </td>

                      <td className="py-3 px-4 text-[#42526E]">
                        {meeting.assignment?.assignedSalesName || 'ALSM Service Team'}
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-medium text-[#091E42]">{dateStr}</div>
                        <div className="text-xs text-[#42526E]">
                          {timeStr}
                          {meeting.scheduling?.timezone ? ` (${meeting.scheduling.timezone})` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-4">{renderStatusBadge(meeting.status)}</td>

                      <td className="align-middle py-3 px-4 text-center">
                        <div className="inline-flex items-center space-x-2">
                          <Button
                            variant="secondary"
                            onClick={() => {
                              setSelectedMeeting(meeting);
                              setShowDetailsModal(true);
                            }}
                            className="text-xs px-2.5 py-1"
                          >
                            Details
                          </Button>

                          {isConfirmed && hasMeetUrl && (
                            <Button
                              variant="primary"
                              onClick={() =>
                                window.open(
                                  meeting.scheduling.meetingUrl,
                                  '_blank',
                                  'noopener,noreferrer',
                                )
                              }
                              className="text-xs px-2.5 py-1 inline-flex items-center space-x-1"
                            >
                              <Video className="w-3 h-3" />
                              <span>Join Meeting</span>
                            </Button>
                          )}

                          {isConfirmed && !isViewer && (
                            <Button
                              variant="secondary"
                              onClick={() => {
                                setSelectedMeeting(meeting);
                                setRescheduleForm({
                                  scheduledStartTime: meeting.scheduling?.scheduledStartTime || '',
                                  scheduledEndTime: meeting.scheduling?.scheduledEndTime || '',
                                  reason: '',
                                });
                                setShowRescheduleModal(true);
                              }}
                              className="text-xs px-2.5 py-1"
                            >
                              Reschedule
                            </Button>
                          )}

                          {isPending && !isViewer && (
                            <Button
                              variant="secondary"
                              onClick={() => {
                                setSelectedMeeting(meeting);
                                setShowCancelModal(true);
                              }}
                              className="text-xs px-2.5 py-1 text-[#BF2600] border-[#FFBDAD] hover:bg-[#FFEBE6]"
                            >
                              Cancel
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Details Modal */}
      {showDetailsModal && selectedMeeting && (
        <Modal
          isOpen={showDetailsModal}
          onClose={() => setShowDetailsModal(false)}
          title={selectedMeeting.topic}
        >
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between">
              {renderStatusBadge(selectedMeeting.status)}
              <span className="font-mono text-[11px] text-[#6B778C]">
                {selectedMeeting.requestId || 'MTR'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 p-3 bg-[#F8FAFC] border border-[#DFE3E8] rounded-lg">
              <div>
                <div className="text-[10px] font-bold uppercase text-[#6B778C]">Meeting Type</div>
                <div className="font-semibold text-[#091E42] mt-0.5">
                  {getTypeLabel(selectedMeeting.consultationType)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#6B778C]">Related Project</div>
                <div className="font-semibold text-[#091E42] mt-0.5">
                  {selectedMeeting.requirements?.projectName || 'Account-level'}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#6B778C]">Schedule</div>
                <div className="font-semibold text-[#091E42] mt-0.5">
                  {formatMeetingDate(selectedMeeting).dateStr} ·{' '}
                  {formatMeetingDate(selectedMeeting).timeStr}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#6B778C]">Organizer</div>
                <div className="font-semibold text-[#091E42] mt-0.5">
                  {selectedMeeting.assignment?.assignedSalesName || 'ALSM Service Team'}
                </div>
              </div>
            </div>

            {selectedMeeting.requirements?.businessRequirements && (
              <div>
                <div className="text-[10px] font-bold uppercase text-[#6B778C] mb-1">
                  Purpose / Agenda
                </div>
                <p className="p-3 bg-[#F8FAFC] border border-[#DFE3E8] rounded-lg text-[#091E42] whitespace-pre-wrap">
                  {selectedMeeting.requirements.businessRequirements}
                </p>
              </div>
            )}

            {selectedMeeting.scheduling?.meetingUrl && (
              <div className="p-3 bg-[#E8F1FF] border border-[#B3D4FF] rounded-lg flex items-center justify-between gap-2">
                <div className="truncate text-[#244A70] font-medium">
                  {selectedMeeting.scheduling.meetingUrl}
                </div>
                <div className="flex items-center space-x-2 shrink-0">
                  <Button
                    variant="secondary"
                    onClick={() => handleCopyLink(selectedMeeting.scheduling.meetingUrl!)}
                    className="text-xs px-2 py-1"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() =>
                      window.open(
                        selectedMeeting.scheduling.meetingUrl,
                        '_blank',
                        'noopener,noreferrer',
                      )
                    }
                    className="text-xs px-3 py-1"
                  >
                    Join Meeting
                  </Button>
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-[#E5EAF0]">
              <Button variant="secondary" onClick={() => setShowDetailsModal(false)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Reschedule Modal */}
      {showRescheduleModal && selectedMeeting && (
        <Modal
          isOpen={showRescheduleModal}
          onClose={() => setShowRescheduleModal(false)}
          title="Request Reschedule"
        >
          <form noValidate onSubmit={handleRescheduleSubmit} className="space-y-4 text-xs">
            <p className="text-[#42526E]">
              Request a new schedule slot for <strong>{selectedMeeting.topic}</strong>.
            </p>

            <div>
              <label className="block font-bold text-[#091E42] mb-1">
                Proposed Start Time <span className="text-rose-500">*</span>
              </label>
              <input
                type="datetime-local"
                required
                value={rescheduleForm.scheduledStartTime.slice(0, 16)}
                onChange={(e) =>
                  setRescheduleForm({ ...rescheduleForm, scheduledStartTime: e.target.value })
                }
                className="w-full px-3 py-2 border border-[#DFE3E8] rounded-lg text-[#091E42]"
              />
            </div>

            <div>
              <label className="block font-bold text-[#091E42] mb-1">
                Proposed End Time <span className="text-rose-500">*</span>
              </label>
              <input
                type="datetime-local"
                required
                value={rescheduleForm.scheduledEndTime.slice(0, 16)}
                onChange={(e) =>
                  setRescheduleForm({ ...rescheduleForm, scheduledEndTime: e.target.value })
                }
                className="w-full px-3 py-2 border border-[#DFE3E8] rounded-lg text-[#091E42]"
              />
            </div>

            <div>
              <label className="block font-bold text-[#091E42] mb-1">
                Reason <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                required
                placeholder="Explain why you need to reschedule..."
                value={rescheduleForm.reason}
                onChange={(e) => setRescheduleForm({ ...rescheduleForm, reason: e.target.value })}
                className="w-full p-2.5 border border-[#DFE3E8] rounded-lg text-[#091E42]"
              />
            </div>

            <div className="flex justify-end space-x-2 pt-3 border-t border-[#E5EAF0]">
              <Button variant="secondary" type="button" onClick={() => setShowRescheduleModal(false)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={submitting}>
                {submitting ? 'Submitting...' : 'Submit Request'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Cancel Modal */}
      {showCancelModal && selectedMeeting && (
        <Modal
          isOpen={showCancelModal}
          onClose={() => setShowCancelModal(false)}
          title="Cancel Meeting Request"
        >
          <form noValidate onSubmit={handleCancelSubmit} className="space-y-4 text-xs">
            <p className="text-[#42526E]">
              Are you sure you want to cancel <strong>{selectedMeeting.topic}</strong>?
            </p>

            <div>
              <label className="block font-bold text-[#091E42] mb-1">
                Cancellation Reason <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                required
                placeholder="Provide a reason for cancelling..."
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="w-full p-2.5 border border-[#DFE3E8] rounded-lg text-[#091E42]"
              />
            </div>

            <div className="flex justify-end space-x-2 pt-3 border-t border-[#E5EAF0]">
              <Button variant="secondary" type="button" onClick={() => setShowCancelModal(false)}>
                Keep Request
              </Button>
              <Button variant="primary" type="submit" disabled={submitting}>
                {submitting ? 'Cancelling...' : 'Confirm Cancel'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
