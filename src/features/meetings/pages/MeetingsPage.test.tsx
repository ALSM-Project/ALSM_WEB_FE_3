import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { MeetingsPage } from './MeetingsPage';
import { meetingRequestsApi } from '../api/meeting-requests.api';
import { projectService } from '@/features/projects/services/project.service';
import type { MeetingRequest } from '../types/meeting';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('@/app/providers', () => ({
  useAuth: () => ({
    user: { id: 'usr-001', email: 'customer@acme.com', fullName: 'John Doe', role: 'ORGANIZATION_OWNER' },
  }),
}));

vi.mock('@/context/WorkspaceContext', () => ({
  useWorkspace: () => ({
    organization: { id: 'org-001', name: 'Acme Corp' },
  }),
}));

vi.mock('../api/meeting-requests.api', () => ({
  meetingRequestsApi: {
    listMeetingRequests: vi.fn(),
    getConsultationTypes: vi.fn(),
    createMeetingRequest: vi.fn(),
    rescheduleMeeting: vi.fn(),
    cancelMeeting: vi.fn(),
    getOrganizationMembers: vi.fn(),
  },
}));

vi.mock('@/features/projects/services/project.service', () => ({
  projectService: {
    getProjects: vi.fn(),
  },
}));

const futureIsoStart = new Date(Date.now() + 86400000).toISOString();
const futureIsoEnd = new Date(Date.now() + 90000000).toISOString();

const mockMeetings: MeetingRequest[] = [
  {
    id: 'meet-001',
    requestId: 'MTR-2026-001',
    customer: {
      fullName: 'John Doe',
      companyName: 'Acme Corp',
      email: 'customer@acme.com',
      customerType: 'EXISTING_CUSTOMER',
      organizationId: 'org-001',
    },
    topic: 'Enterprise Architecture & AST Validation Review',
    consultationType: 'TECHNICAL',
    priority: 'HIGH',
    status: 'CONFIRMED',
    requirements: {
      serviceMode: 'ALSM_MANAGED',
      legacySystemType: 'COBOL',
      estimatedScreens: 12,
      estimatedPrograms: 45,
      estimatedProjectScale: 'LARGE',
      businessRequirements: 'Technical deep-dive on AST paragraph mapping and Spring Boot structure.',
      projectId: 'proj-001',
      projectName: 'Core Banking Migration',
    },
    scheduling: {
      scheduledStartTime: futureIsoStart,
      scheduledEndTime: futureIsoEnd,
      timezone: 'Asia/Ho_Chi_Minh',
      durationMinutes: 60,
      format: 'GOOGLE_MEET',
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      meetingCode: 'alsm-arch-demo',
      calendarIntegrationStatus: 'CONNECTED',
      attendeeEmails: ['customer@acme.com', 'architect@alsm.io'],
    },
    assignment: {
      assignedSalesId: 'staff-001',
      assignedSalesName: 'Senior Architect ALSM',
      assignedSalesEmail: 'architect@alsm.io',
    },
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:00:00Z',
  },
  {
    id: 'meet-002',
    requestId: 'MTR-2026-002',
    customer: {
      fullName: 'John Doe',
      companyName: 'Acme Corp',
      email: 'customer@acme.com',
      customerType: 'EXISTING_CUSTOMER',
      organizationId: 'org-001',
    },
    topic: 'Initial Kickoff & Ingestion Consultation',
    consultationType: 'LEGACY_MODERNIZATION',
    priority: 'MEDIUM',
    status: 'COMPLETED',
    requirements: {
      serviceMode: 'ALSM_MANAGED',
      legacySystemType: 'BMS/CICS',
      estimatedScreens: 20,
      estimatedPrograms: 10,
      estimatedProjectScale: 'MEDIUM',
      businessRequirements: 'Review BMS screens and ingestion pipeline.',
    },
    scheduling: {
      scheduledStartTime: '2026-10-20T09:00:00Z',
      scheduledEndTime: '2026-10-20T10:00:00Z',
      timezone: 'Asia/Ho_Chi_Minh',
      durationMinutes: 60,
      format: 'GOOGLE_MEET',
      meetingUrl: 'https://meet.google.com/xyz-uvwx-rst',
      calendarIntegrationStatus: 'CONNECTED',
    },
    assignment: {
      assignedSalesName: 'Lead Modernization Engineer',
    },
    createdAt: '2026-10-15T10:00:00Z',
    updatedAt: '2026-10-15T10:00:00Z',
  },
];

describe('MeetingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(meetingRequestsApi.getConsultationTypes).mockResolvedValue([
      { key: 'TECHNICAL', label: 'Technical Clarification', description: '', recommendedDurationMinutes: 45 },
      { key: 'ENTERPRISE_ARCHITECTURE', label: 'Deliverable Review', description: '', recommendedDurationMinutes: 60 },
    ]);
    vi.mocked(meetingRequestsApi.getOrganizationMembers).mockResolvedValue([
      { id: 'mem-001', name: 'Alice Engineer', email: 'alice@acme.com', role: 'MEMBER', status: 'Active' },
    ]);
    vi.mocked(projectService.getProjects).mockResolvedValue([
      { id: 'proj-001', name: 'Core Banking Migration' } as any,
    ]);
  });

  const renderComponent = () =>
    render(
      <MemoryRouter>
        <MeetingsPage />
      </MemoryRouter>,
    );

  it('renders page header, 3 summary metrics, Next Scheduled Meeting, and Meeting History table', async () => {
    vi.mocked(meetingRequestsApi.listMeetingRequests).mockResolvedValue({
      items: mockMeetings,
      limit: 100,
      pagination: {
        nextCursor: null,
        previousCursor: null,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      statusCounts: { CONFIRMED: 1, COMPLETED: 1 },
    });

    renderComponent();

    expect(screen.getByRole('heading', { name: /Meetings & Consultations/i })).toBeInTheDocument();
    expect(screen.queryByText('Coordinate with your ALSM modernization team.')).not.toBeInTheDocument();

    expect(screen.getByText('Upcoming Meetings')).toBeInTheDocument();
    expect(screen.getByText('Pending Requests')).toBeInTheDocument();
    expect(screen.getByText('Completed Meetings')).toBeInTheDocument();
    expect(screen.getByText('Next Scheduled Meeting')).toBeInTheDocument();

    expect((await screen.findAllByText('Enterprise Architecture & AST Validation Review')).length).toBeGreaterThan(0);
    expect(screen.getByText('Initial Kickoff & Ingestion Consultation')).toBeInTheDocument();
  });

  it('loads and opens a confirmed manual invitation without a workspace ID after refresh', async () => {
    const confirmedMeeting = {
      ...mockMeetings[0],
      customer: { ...mockMeetings[0].customer, organizationId: undefined },
      scheduling: { ...mockMeetings[0].scheduling, calendarIntegrationStatus: 'MANUAL' as const },
    };
    const confirmedResponse = {
      items: [confirmedMeeting],
      limit: 100,
      pagination: {
        nextCursor: null,
        previousCursor: null,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      statusCounts: { CONFIRMED: 1 },
    };
    vi.mocked(meetingRequestsApi.listMeetingRequests)
      .mockResolvedValueOnce({ ...confirmedResponse, items: [], statusCounts: {} })
      .mockResolvedValue(confirmedResponse);
    const windowOpenSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    renderComponent();

    expect(await screen.findByText('No Meeting Requests Found')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    const joinButtons = await screen.findAllByRole('button', { name: /Join Meeting/i });
    expect(joinButtons.length).toBeGreaterThan(0);
    fireEvent.click(joinButtons[0]);

    expect(windowOpenSpy).toHaveBeenCalledWith(
      'https://meet.google.com/abc-defg-hij',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('shows empty state when no meetings exist', async () => {
    vi.mocked(meetingRequestsApi.listMeetingRequests).mockResolvedValue({
      items: [],
      limit: 100,
      pagination: {
        nextCursor: null,
        previousCursor: null,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      statusCounts: {},
    });

    renderComponent();

    expect(await screen.findByText('No Meeting Requests Found')).toBeInTheDocument();
  });

  it('shows network error state rather than empty state when API fails', async () => {
    vi.mocked(meetingRequestsApi.listMeetingRequests).mockRejectedValueOnce(new Error('Network Error'));

    renderComponent();

    expect(await screen.findByText('Unable to load meetings')).toBeInTheDocument();
    expect(screen.queryByText('No Meeting Requests Found')).not.toBeInTheDocument();
  });

  it('navigates to the Request Meeting page when clicking Request Meeting', async () => {
    vi.mocked(meetingRequestsApi.listMeetingRequests).mockResolvedValue({
      items: mockMeetings,
      limit: 100,
      pagination: {
        nextCursor: null,
        previousCursor: null,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      statusCounts: {},
    });

    renderComponent();

    const requestBtns = screen.getAllByRole('button', { name: /Request Meeting/i });
    expect(requestBtns.length).toBeGreaterThan(0);
    fireEvent.click(requestBtns[0]);

    expect(mockNavigate).toHaveBeenCalledWith('/meeting-requests/new');
  });
});
