import { NativeSelect } from '@/shared/ui/NativeSelect';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  MessageSquare,
  Search,
  Plus,
  RefreshCw,
  Send,
  Paperclip,
  User,
  ShieldCheck,
  FolderGit2,
  HelpCircle,
  X,
  FileText,
  Eye,
  AlertCircle,
  Lock,
  ExternalLink,
  Briefcase,
} from 'lucide-react';
import { useAuth } from '@/app/providers';
import { useWorkspace } from '@/context/WorkspaceContext';
import { Button, Modal } from '@/shared/ui';
import { conversationsApi } from '../api/conversations.api';
import type {
  ConversationItem,
  ConversationMessageItem,
  ConversationType,
} from '../types/conversation';
import { projectService } from '@/features/projects/services/project.service';
import type { Project } from '@/features/projects/types/project';

type FilterTab = 'ALL' | 'PROJECT' | 'SERVICE' | 'UNREAD';
type FetchErrorType = 'NONE' | 'NETWORK' | 'ACCESS_DENIED';

interface AssignedTeamMember {
  key: string;
  name: string;
  email?: string;
  presentationRole: 'Account Representative' | 'Conversion Specialist' | 'Technical Support';
  conversationId: string;
}

const mapStaffPresentationRole = (
  rawRole?: string,
  conversationType?: ConversationType,
): AssignedTeamMember['presentationRole'] => {
  const role = (rawRole || '').toUpperCase();
  if (
    role.includes('ACCOUNT') ||
    role.includes('SALES') ||
    role.includes('REPRESENTATIVE') ||
    conversationType === 'GENERAL'
  ) {
    return 'Account Representative';
  }
  if (
    role.includes('SUPPORT') ||
    conversationType === 'SUPPORT'
  ) {
    return 'Technical Support';
  }
  return 'Conversion Specialist';
};

const getCategoryLabel = (type?: ConversationType): string => {
  switch (type) {
    case 'PROJECT':
      return 'Project Discussions';
    case 'GENERAL':
      return 'Contract & Billing';
    case 'SUPPORT':
    default:
      return 'Technical Support';
  }
};

const getMessageRoleLabel = (senderRole?: string): string => {
  const role = (senderRole || '').toUpperCase();
  if (role === 'CUSTOMER') return 'Client';
  if (role === 'SALES_REP') return 'Account Representative';
  if (role === 'SUPPORT') return 'Technical Support';
  if (role === 'STAFF' || role === 'ADMIN') return 'ALSM Team';
  return senderRole || 'ALSM Team';
};

const classifyApiError = (err: any): FetchErrorType => {
  const status = err?.status ?? err?.response?.status;
  const message = String(err?.message || '').toLowerCase();
  if (status === 401 || status === 403 || message.includes('forbidden') || message.includes('access denied') || message.includes('permission')) {
    return 'ACCESS_DENIED';
  }
  return 'NETWORK';
};

export const ConversationsPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { organization } = useWorkspace();
  const [searchParams] = useSearchParams();

  const activeProjectIdParam = searchParams.get('projectId') || '';

  // Data state
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConversation, setActiveConversation] = useState<ConversationItem | null>(null);
  const [messages, setMessages] = useState<ConversationMessageItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<FetchErrorType>('NONE');
  const [messagesLoading, setMessagesLoading] = useState<boolean>(false);
  const [messagesError, setMessagesError] = useState<FetchErrorType>('NONE');
  const [sending, setSending] = useState<boolean>(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const wsRef = useRef<WebSocket | null>(null);

  // Filters & Search
  const [searchTerm, setSearchTerm] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('ALL');

  // Composer
  const [messageText, setMessageText] = useState('');
  const [attachedFiles, setAttachedFiles] = useState<Array<{ name: string; size: number }>>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Projects & New Conversation Modal
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState<boolean>(false);
  const [showNewModal, setShowNewModal] = useState<boolean>(false);
  const [creating, setCreating] = useState<boolean>(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [newFiles, setNewFiles] = useState<Array<{ name: string; size: number }>>([]);
  const newFileInputRef = useRef<HTMLInputElement>(null);
  const [newForm, setNewForm] = useState<{
    title: string;
    conversationType: ConversationType;
    projectId: string;
    initialMessage: string;
  }>({
    title: '',
    conversationType: 'PROJECT',
    projectId: '',
    initialMessage: '',
  });

  // Role detection: Viewer is read-only
  const userRole = (user?.role || '').toUpperCase();
  const isViewer = userRole === 'VIEWER';

  // Load authorized projects for linkage
  useEffect(() => {
    projectService
      .getProjects()
      .then((data) => {
        if (Array.isArray(data)) {
          setProjects(data);
        }
      })
      .catch((err) => {
        console.warn('Failed to load projects for conversations:', err);
      })
      .finally(() => {
        setProjectsLoaded(true);
      });
  }, []);

  // Load messages for a selected conversation
  const loadMessages = async (convId: string) => {
    try {
      setMessagesLoading(true);
      setMessagesError('NONE');
      const list = await conversationsApi.listMessages(convId);
      setMessages(Array.isArray(list) ? list : []);

      // Reset unread count locally & notify backend if supported
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c)),
      );
      if (typeof conversationsApi.markAsRead === 'function') {
        conversationsApi.markAsRead(convId).catch(() => {});
      }
    } catch (err) {
      console.error('Failed to load messages:', err);
      setMessagesError(classifyApiError(err));
      setMessages([]);
    } finally {
      setMessagesLoading(false);
      setTimeout(scrollToBottom, 100);
    }
  };

  // Fetch conversations
  const fetchConversations = async (autoSelectId?: string) => {
    try {
      setLoading(true);
      setFetchError('NONE');
      const data = await conversationsApi.list({
        organizationId: organization?.id,
        projectId: activeProjectIdParam || undefined,
      });

      const list = Array.isArray(data) ? data : [];
      setConversations(list);

      if (list.length > 0) {
        const toSelect = autoSelectId
          ? list.find((c) => c.id === autoSelectId) || list[0]
          : activeConversation
          ? list.find((c) => c.id === activeConversation.id) || list[0]
          : list[0];
        setActiveConversation(toSelect);
        loadMessages(toSelect.id);
      } else {
        setActiveConversation(null);
        setMessages([]);
      }
    } catch (err) {
      console.error('Failed to load conversations:', err);
      setFetchError(classifyApiError(err));
      setConversations([]);
      setActiveConversation(null);
      setMessages([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConversations();
  }, [organization?.id, activeProjectIdParam]);

  // Scroll messages to bottom
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  };

  // Setup WebSocket for active conversation
  useEffect(() => {
    if (!activeConversation) return;

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    const ws = conversationsApi.createWebSocket(
      activeConversation.id,
      { id: user?.id, email: user?.email, fullName: user?.fullName },
      {
        onOpen: () => setWsConnected(true),
        onClose: () => setWsConnected(false),
        onError: () => setWsConnected(false),
        onMessage: (newMsg) => {
          if (newMsg.conversationId === activeConversation.id) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === newMsg.id)) return prev;
              return [...prev, newMsg];
            });
            setTimeout(scrollToBottom, 100);
          }
        },
        onConversationUpdated: (updated) => {
          setConversations((prev) =>
            prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)),
          );
        },
      },
    );

    wsRef.current = ws;

    return () => {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [activeConversation?.id, user?.email]);

  // Derived filtered conversations
  const filteredConversations = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return conversations.filter((conv) => {
      if (filterTab === 'PROJECT') {
        const isProj = conv.conversationType === 'PROJECT' || Boolean(conv.projectId);
        if (!isProj) return false;
      } else if (filterTab === 'SERVICE') {
        const isService = conv.conversationType === 'SUPPORT' || conv.conversationType === 'GENERAL';
        if (!isService) return false;
      } else if (filterTab === 'UNREAD') {
        if (!conv.unreadCount || conv.unreadCount <= 0) return false;
      }

      if (query) {
        const haystack = [
          conv.title,
          conv.projectName,
          typeof conv.lastMessage === 'string' ? conv.lastMessage : '',
          conv.assignedToName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  }, [conversations, filterTab, searchTerm]);

  // Assigned Service Team derived strictly from real conversation participants / assignments
  const assignedTeam = useMemo<AssignedTeamMember[]>(() => {
    const map = new Map<string, AssignedTeamMember>();

    for (const conv of conversations) {
      const alsmParticipants = (conv.participants || []).filter(
        (p) =>
          p.type === 'ALSM' &&
          !/engineer|conversion_staff|staff/i.test(p.role || '') &&
          !/^staff@/i.test(p.email || ''),
      );
      if (alsmParticipants.length > 0) {
        for (const p of alsmParticipants) {
          if (!p.name) continue;
          const key = p.name.trim().toLowerCase();
          if (!map.has(key)) {
            map.set(key, {
              key,
              name: p.name,
              email: p.email,
              presentationRole: mapStaffPresentationRole(p.role, conv.conversationType),
              conversationId: conv.id,
            });
          }
        }
      } else if (conv.assignedToName) {
        const key = conv.assignedToName.trim().toLowerCase();
        if (!map.has(key)) {
          map.set(key, {
            key,
            name: conv.assignedToName,
            email: conv.assignedToEmail,
            presentationRole: mapStaffPresentationRole(undefined, conv.conversationType),
            conversationId: conv.id,
          });
        }
      }
    }

    for (const proj of projects as Array<{
      assignedTeamLeadId?: string;
      assignedTeamLeadName?: string;
    }>) {
      if (proj.assignedTeamLeadName) {
        const key = proj.assignedTeamLeadName.trim().toLowerCase();
        if (!map.has(key)) {
          map.set(key, {
            key,
            name: proj.assignedTeamLeadName,
            presentationRole: 'Account Representative',
            conversationId: '',
          });
        }
      }
    }

    return Array.from(map.values()).slice(0, 4);
  }, [conversations, projects]);

  // Check if active conversation has a valid authorized project for "View Project"
  const activeAuthorizedProject = useMemo(() => {
    if (!activeConversation?.projectId) return null;
    const found = projects.find((p) => p.id === activeConversation.projectId);
    return found || (activeConversation.projectName ? { id: activeConversation.projectId, name: activeConversation.projectName } : null);
  }, [activeConversation, projects]);

  // Active conversation ALSM participants
  const activeAlsmParticipants = useMemo(() => {
    if (!activeConversation) return [];
    const alsm = (activeConversation.participants || []).filter(
      (p) =>
        p.type === 'ALSM' &&
        !/engineer|conversion_staff|staff/i.test(p.role || '') &&
        !/^staff@/i.test(p.email || ''),
    );
    if (alsm.length > 0) return alsm;
    if (activeConversation.assignedToName) {
      return [
        {
          name: activeConversation.assignedToName,
          email: activeConversation.assignedToEmail || '',
          role: mapStaffPresentationRole(undefined, activeConversation.conversationType),
          type: 'ALSM' as const,
        },
      ];
    }
    return [];
  }, [activeConversation]);

  // Handle Send Message
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isViewer) return;
    if ((!messageText.trim() && attachedFiles.length === 0) || !activeConversation || sending) {
      return;
    }

    try {
      setSending(true);
      setSendError(null);
      const attachments = attachedFiles.map((f) => ({
        name: f.name,
        size: f.size,
        mimeType: 'application/octet-stream',
      }));

      const createdMsg = await conversationsApi.postMessage(activeConversation.id, {
        content: messageText.trim() || 'Attached file(s)',
        attachments,
      });

      setMessages((prev) => {
        if (prev.some((m) => m.id === createdMsg.id)) return prev;
        return [...prev, createdMsg];
      });

      setMessageText('');
      setAttachedFiles([]);

      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConversation.id
            ? {
                ...c,
                lastMessage: messageText.trim() || 'Attached file(s)',
                lastMessageAt: new Date().toISOString(),
              }
            : c,
        ),
      );

      setTimeout(scrollToBottom, 100);
    } catch (err: any) {
      console.error('Failed to post message:', err);
      setSendError(err?.message || 'Unable to send message. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const filesArray = Array.from(e.target.files).map((f) => ({
        name: f.name,
        size: f.size,
      }));
      setAttachedFiles((prev) => [...prev, ...filesArray]);
    }
  };

  const handleNewFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const filesArray = Array.from(e.target.files).map((f) => ({
        name: f.name,
        size: f.size,
      }));
      setNewFiles((prev) => [...prev, ...filesArray]);
    }
  };

  const openNewConversationModal = (defaultType?: ConversationType) => {
    const resolvedType: ConversationType =
      defaultType || (projects.length > 0 ? 'PROJECT' : 'SUPPORT');
    setCreateError(null);
    setNewFiles([]);
    setNewForm({
      title: '',
      conversationType: resolvedType,
      projectId: resolvedType === 'PROJECT' && projects.length === 1 ? projects[0].id : '',
      initialMessage: '',
    });
    setShowNewModal(true);
  };

  const handleCreateConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newForm.title.trim()) {
      setCreateError('Subject is required.');
      return;
    }
    if (newForm.conversationType === 'PROJECT' && !newForm.projectId) {
      setCreateError('Please select a related project for Project Discussions.');
      return;
    }

    try {
      setCreating(true);
      setCreateError(null);
      const selectedProject = projects.find((p) => p.id === newForm.projectId);
      const created = await conversationsApi.create({
        title: newForm.title.trim(),
        conversationType: newForm.conversationType,
        projectId: newForm.conversationType === 'PROJECT' ? newForm.projectId : newForm.projectId || undefined,
        projectName: selectedProject?.name,
        organizationId: organization?.id,
        customerName: user?.fullName || user?.email?.split('@')[0] || 'Client User',
        customerEmail: user?.email || 'client@enterprise.com',
        companyName: organization?.name || 'Enterprise Customer',
        initialMessage: newForm.initialMessage.trim() || undefined,
      });

      if (newFiles.length > 0 && created?.id) {
        await conversationsApi.postMessage(created.id, {
          content: 'Attached reference file(s)',
          attachments: newFiles.map((f) => ({
            name: f.name,
            size: f.size,
            mimeType: 'application/octet-stream',
          })),
        });
      }

      setShowNewModal(false);
      setNewFiles([]);
      setNewForm({
        title: '',
        conversationType: projects.length > 0 ? 'PROJECT' : 'SUPPORT',
        projectId: '',
        initialMessage: '',
      });

      await fetchConversations(created.id);
    } catch (err: any) {
      console.error('Failed to create conversation:', err);
      setCreateError(err?.message || 'Failed to create conversation. Please try again.');
    } finally {
      setCreating(false);
    }
  };

  const formatTime = (iso?: string) => {
    if (!iso) return '';
    const date = new Date(iso);
    const now = new Date();
    const isToday =
      date.getDate() === now.getDate() &&
      date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear();

    if (isToday) {
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  const hasActiveFilters = Boolean(searchTerm.trim()) || filterTab !== 'ALL';

  const renderListEmptyOrError = () => {
    if (loading && conversations.length === 0) {
      return (
        <div className="p-8 text-center text-xs text-[#6B778C]">
          <RefreshCw className="w-5 h-5 mx-auto mb-2 animate-spin text-[#244A70]" />
          Loading conversations...
        </div>
      );
    }

    if (fetchError === 'ACCESS_DENIED') {
      return (
        <div className="p-6 text-center text-xs space-y-2">
          <Lock className="w-7 h-7 mx-auto text-[#FF5630]" />
          <p className="font-semibold text-[#091E42]">Access denied</p>
          <p className="text-[11px] text-[#42526E]">
            Your account does not have permission to view conversations for this organization.
          </p>
        </div>
      );
    }

    if (fetchError === 'NETWORK') {
      return (
        <div className="p-6 text-center text-xs space-y-2.5">
          <AlertCircle className="w-7 h-7 mx-auto text-[#FF5630]" />
          <p className="font-semibold text-[#091E42]">Unable to load conversations</p>
          <p className="text-[11px] text-[#42526E]">
            A network or server error occurred while retrieving your channels.
          </p>
          <Button variant="secondary" onClick={() => fetchConversations()} className="text-xs">
            Retry
          </Button>
        </div>
      );
    }

    if (filterTab === 'PROJECT' && projectsLoaded && projects.length === 0 && filteredConversations.length === 0) {
      return (
        <div className="p-6 text-center text-xs space-y-2.5">
          <FolderGit2 className="w-7 h-7 mx-auto text-[#6B778C]" />
          <p className="font-semibold text-[#091E42]">No assigned project</p>
          <p className="text-[11px] text-[#42526E]">
            Your organization does not have an assigned modernization project yet. You can still reach ALSM through Technical Support or Contract &amp; Billing.
          </p>
          {!isViewer && (
            <Button
              variant="secondary"
              onClick={() => openNewConversationModal('SUPPORT')}
              className="text-xs"
            >
              Contact Support
            </Button>
          )}
        </div>
      );
    }

    if (conversations.length > 0 && filteredConversations.length === 0 && hasActiveFilters) {
      return (
        <div className="p-6 text-center text-xs space-y-2.5">
          <Search className="w-7 h-7 mx-auto text-[#6B778C]" />
          <p className="font-semibold text-[#091E42]">No results matching search</p>
          <p className="text-[11px] text-[#42526E]">
            No conversations match your current search or filter criteria.
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              setSearchTerm('');
              setFilterTab('ALL');
            }}
            className="text-xs"
          >
            Clear Filters
          </Button>
        </div>
      );
    }

    return (
      <div className="p-6 text-center text-xs space-y-2.5">
        <MessageSquare className="w-7 h-7 mx-auto text-[#6B778C]" />
        <p className="font-semibold text-[#091E42]">No conversations yet</p>
        <p className="text-[11px] text-[#42526E]">
          {projectsLoaded && projects.length === 0
            ? 'No project is assigned yet. Start an account-level Technical Support or Contract & Billing conversation.'
            : 'Start a conversation to collaborate with your assigned ALSM modernization team.'}
        </p>
        {!isViewer && (
          <Button
            variant="primary"
            onClick={() => openNewConversationModal()}
            className="text-xs"
          >
            New Conversation
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="w-full space-y-4 min-w-0">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-5 rounded-xl border border-[#D9E2EC]">
        <div>
          <h1 className="text-xl font-bold text-[#091E42] tracking-tight">Conversations</h1>
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          <Button
            variant="secondary"
            onClick={() => fetchConversations()}
            disabled={loading}
            className="text-xs flex items-center space-x-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>

          {!isViewer && (
            <Button
              variant="primary"
              onClick={() => openNewConversationModal()}
              className="text-xs flex items-center space-x-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Conversation</span>
            </Button>
          )}
        </div>
      </div>

      {/* Assigned Service Team Strip */}
      <div className="bg-white rounded-xl border border-[#D9E2EC] px-4 py-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center space-x-2 shrink-0">
            <ShieldCheck className="w-4 h-4 text-[#244A70]" />
            <span className="text-xs font-bold text-[#091E42] uppercase tracking-wider">
              Assigned Service Team
            </span>
          </div>

          {assignedTeam.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2.5 flex-1 lg:justify-end">
              {assignedTeam.map((member) => (
                <div
                  key={member.key}
                  className="flex items-center space-x-2.5 px-3 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#DFE3E8] text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#091E42] truncate">{member.name}</div>
                    <div className="text-[10px] text-[#42526E] truncate">
                      {member.presentationRole}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const target = conversations.find((c) => c.id === member.conversationId);
                      if (target) {
                        setActiveConversation(target);
                        loadMessages(target.id);
                      }
                    }}
                    className="text-[11px] font-semibold text-link hover:underline shrink-0 cursor-pointer"
                  >
                    Message
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 flex-1 lg:justify-end text-xs text-[#42526E]">
              <span>
                No ALSM representative assigned yet. Use Technical Support or Contract &amp; Billing for account assistance.
              </span>
              {!isViewer && (
                <button
                  type="button"
                  onClick={() => openNewConversationModal('SUPPORT')}
                  className="text-xs font-semibold text-link hover:underline cursor-pointer"
                >
                  Open Support Channel
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main 2-Panel Enterprise Messaging Workspace */}
      <div className="w-full bg-white rounded-xl border border-[#D9E2EC] overflow-hidden flex flex-col md:flex-row h-[calc(100dvh-12rem)] min-h-[520px] max-h-[760px] min-w-0">
        {/* Left Panel: Conversation List */}
        <div className={`w-full md:w-[270px] xl:w-[340px] shrink-0 border-b md:border-b-0 md:border-r border-[#D9E2EC] flex-col bg-[#F8FAFC] min-h-0 ${activeConversation ? 'hidden md:flex' : 'flex flex-1 md:flex-initial'}`}>
          {/* Search & Filters */}
          <div className="p-3 border-b border-[#D9E2EC] bg-white space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-[#6B778C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none shrink-0" />
              <input
                type="text"
                placeholder="Search conversations..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full h-8 pl-9 pr-3 py-0 text-xs bg-[#F4F6F8] border border-[#DFE3E8] rounded-lg focus:outline-none focus:border-focus text-[#091E42]"
              />
            </div>

            {/* Filter Pills: All, Projects, Service, Unread */}
            <div className="flex items-center space-x-1.5 overflow-x-auto text-[11px] font-semibold">
              {(
                [
                  { key: 'ALL', label: 'All' },
                  { key: 'PROJECT', label: 'Projects' },
                  { key: 'SERVICE', label: 'Service' },
                  { key: 'UNREAD', label: 'Unread' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilterTab(tab.key)}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    filterTab === tab.key
                      ? 'bg-primary text-white'
                      : 'bg-[#EBECF0] text-[#42526E] hover:bg-[#DFE1E6]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Conversation Items List */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#E5EAF0]">
            {loading && conversations.length === 0
              ? renderListEmptyOrError()
              : fetchError !== 'NONE' || filteredConversations.length === 0
              ? renderListEmptyOrError()
              : filteredConversations.map((conv) => {
                  const isSelected = activeConversation?.id === conv.id;
                  const isProject = conv.conversationType === 'PROJECT' || Boolean(conv.projectId);

                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => {
                        setActiveConversation(conv);
                        loadMessages(conv.id);
                      }}
                      className={`w-full text-left p-3.5 transition-colors flex items-start space-x-3 cursor-pointer ${
                        isSelected
                          ? 'bg-brand-surface border-l-4 border-brand-accent'
                          : 'hover:bg-[#F4F6F8] bg-white'
                      }`}
                    >
                      <div className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center bg-[#244A70] text-white">
                        {isProject ? (
                          <FolderGit2 className="w-4 h-4" />
                        ) : conv.conversationType === 'GENERAL' ? (
                          <Briefcase className="w-4 h-4" />
                        ) : (
                          <HelpCircle className="w-4 h-4" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-0.5">
                          <h4 className="font-bold text-xs text-[#091E42] truncate">
                            {conv.title}
                          </h4>
                          <span className="text-[10px] text-[#6B778C] shrink-0 ml-1.5 font-medium">
                            {formatTime(conv.lastMessageAt || conv.createdAt)}
                          </span>
                        </div>

                        <div className="flex items-center flex-wrap gap-1 mb-1">
                          {conv.projectName && (
                            <span className="inline-block text-[10px] font-semibold text-[#244A70] bg-[#E8F1FF] px-1.5 py-0.5 rounded truncate max-w-[160px]">
                              {conv.projectName}
                            </span>
                          )}
                          <span className="inline-block text-[10px] font-medium text-[#42526E] bg-[#F4F5F7] px-1.5 py-0.5 rounded">
                            {getCategoryLabel(conv.conversationType)}
                          </span>
                        </div>

                        <p className="text-[11px] text-[#42526E] truncate leading-snug">
                          {typeof conv.lastMessage === 'string'
                            ? conv.lastMessage
                            : (conv.lastMessage as any)?.content || 'No messages yet'}
                        </p>

                        <div className="flex items-center justify-between mt-1.5 pt-1 border-t border-[#F1F3F5] text-[10px] text-[#6B778C]">
                          <span className="flex items-center space-x-1 truncate max-w-[180px]">
                            <User className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              {conv.assignedToName || 'ALSM Service Team'}
                            </span>
                          </span>

                          {conv.unreadCount > 0 && (
                            <span className="px-1.5 py-0.5 bg-[#244A70] text-white text-[9px] font-bold rounded-full">
                              {conv.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
          </div>
        </div>

        {/* Right Panel: Conversation Detail Workspace */}
        <div className={`flex-1 flex flex-col bg-white min-w-0 min-h-0 h-full ${activeConversation ? 'flex' : 'hidden md:flex'}`}>
          {activeConversation ? (
            <>
              {/* Workspace Header */}
              <div className="p-3.5 px-5 border-b border-[#D9E2EC] flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white shrink-0">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center flex-wrap gap-2">
                    <h3 className="font-bold text-sm text-[#091E42] truncate">
                      {activeConversation.title}
                    </h3>
                    <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[#E8F1FF] text-[#244A70]">
                      {getCategoryLabel(activeConversation.conversationType)}
                    </span>
                  </div>

                  <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#42526E] mt-1">
                    {activeConversation.projectName && (
                      <span className="flex items-center space-x-1">
                        <FolderGit2 className="w-3 h-3 text-[#244A70]" />
                        <span className="font-semibold text-[#091E42]">
                          {activeConversation.projectName}
                        </span>
                      </span>
                    )}

                    <span className="flex items-center space-x-1">
                      <ShieldCheck className="w-3 h-3 text-[#36B37E]" />
                      <span>
                        {activeAlsmParticipants.length > 0
                          ? `ALSM: ${activeAlsmParticipants.map((p) => p.name).join(', ')}`
                          : 'ALSM Service Team'}
                      </span>
                    </span>
                  </div>
                </div>

                <div className="flex items-center space-x-2 shrink-0">
                  {activeAuthorizedProject && (
                    <Button
                      variant="secondary"
                      onClick={() => navigate(`/projects/${activeAuthorizedProject.id}`)}
                      className="text-xs flex items-center space-x-1"
                    >
                      <span>View Project</span>
                      <ExternalLink className="w-3 h-3" />
                    </Button>
                  )}

                  <div className="flex items-center space-x-1.5 px-2.5 py-1 bg-[#F4F6F8] rounded-md border border-[#DFE3E8] text-[10px] font-semibold text-[#42526E]">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        wsConnected ? 'bg-[#36B37E]' : 'bg-[#C1C7D0]'
                      }`}
                    />
                    <span>{wsConnected ? 'Live' : 'Synced'}</span>
                  </div>
                </div>
              </div>

              {/* Message Timeline */}
              <div className="flex-1 p-5 overflow-y-auto space-y-4 bg-[#F8FAFC]">
                {messagesLoading ? (
                  <div className="py-16 text-center text-xs text-[#6B778C]">
                    <RefreshCw className="w-5 h-5 mx-auto mb-2 animate-spin text-[#244A70]" />
                    Loading message history...
                  </div>
                ) : messagesError === 'ACCESS_DENIED' ? (
                  <div className="py-16 text-center max-w-sm mx-auto space-y-2">
                    <Lock className="w-8 h-8 text-[#FF5630] mx-auto" />
                    <p className="font-bold text-sm text-[#091E42]">Access denied</p>
                    <p className="text-xs text-[#42526E]">
                      You do not have permission to view messages in this conversation.
                    </p>
                  </div>
                ) : messagesError === 'NETWORK' ? (
                  <div className="py-16 text-center max-w-sm mx-auto space-y-2.5">
                    <AlertCircle className="w-8 h-8 text-[#FF5630] mx-auto" />
                    <p className="font-bold text-sm text-[#091E42]">Failed to load messages</p>
                    <p className="text-xs text-[#42526E]">
                      Please check your connection and try again.
                    </p>
                    <Button
                      variant="secondary"
                      onClick={() => loadMessages(activeConversation.id)}
                      className="text-xs"
                    >
                      Retry
                    </Button>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-20 text-center max-w-sm mx-auto space-y-2">
                    <MessageSquare className="w-8 h-8 text-[#C1C7D0] mx-auto" />
                    <p className="font-bold text-sm text-[#091E42]">No messages yet</p>
                    <p className="text-xs text-[#42526E]">
                      Send a message below to start collaborating with your assigned ALSM team.
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMe =
                      msg.senderEmail?.toLowerCase() === user?.email?.toLowerCase() ||
                      msg.senderRole === 'CUSTOMER';
                    const isSystem = msg.senderRole === 'SYSTEM';

                    if (isSystem) {
                      return (
                        <div key={msg.id} className="text-center my-2">
                          <span className="inline-block px-3 py-1 bg-[#EBECF0] text-[#42526E] text-[11px] font-medium rounded-md">
                            {msg.content}
                          </span>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center space-x-2 mb-1 px-1 text-[11px] text-[#6B778C]">
                          <span className="font-bold text-[#091E42]">{msg.senderName}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                              isMe
                                ? 'bg-[#EBECF0] text-[#42526E]'
                                : 'bg-[#E8F1FF] text-[#244A70]'
                            }`}
                          >
                            {getMessageRoleLabel(msg.senderRole)}
                          </span>
                          <span className="text-[10px] text-[#6B778C]">
                            {formatTime(msg.createdAt)}
                          </span>
                        </div>

                        <div
                          className={`max-w-[75%] rounded-xl p-3.5 text-xs leading-relaxed ${
                            isMe
                              ? 'bg-[#244A70] text-white'
                              : 'bg-white text-[#091E42] border border-[#DFE3E8]'
                          }`}
                        >
                          <p className="whitespace-pre-wrap">{msg.content}</p>

                          {msg.attachments && msg.attachments.length > 0 && (
                            <div className="mt-2.5 pt-2 border-t border-current/15 space-y-1">
                              {msg.attachments.map((att, idx) => (
                                <div
                                  key={idx}
                                  className={`flex items-center justify-between space-x-2 px-2 py-1 rounded text-[11px] ${
                                    isMe
                                      ? 'bg-white/10 text-white'
                                      : 'bg-[#F4F6F8] text-[#244A70]'
                                  }`}
                                >
                                  <div className="flex items-center space-x-1.5 min-w-0">
                                    <FileText className="w-3.5 h-3.5 shrink-0" />
                                    <span className="truncate">{att.name}</span>
                                  </div>
                                  {att.url && (
                                    <a
                                      href={att.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="underline shrink-0 text-[10px]"
                                    >
                                      Open
                                    </a>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Message Composer */}
              <div className="p-3.5 border-t border-[#D9E2EC] bg-white shrink-0">
                {isViewer ? (
                  <div className="p-3 bg-[#F4F6F8] border border-[#DFE3E8] rounded-lg text-xs text-[#42526E] flex items-center space-x-2">
                    <Eye className="w-4 h-4 text-[#6B778C] shrink-0" />
                    <span>Your organization role has read-only access to this conversation.</span>
                  </div>
                ) : (
                  <form noValidate onSubmit={handleSendMessage} className="space-y-2">
                    {sendError && (
                      <div className="px-3 py-1.5 bg-[#FFEBE6] border border-[#FFBDAD] rounded text-[11px] text-[#BF2600] flex items-center justify-between">
                        <span>{sendError}</span>
                        <button type="button" onClick={() => setSendError(null)}>
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {attachedFiles.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pb-1">
                        {attachedFiles.map((file, i) => (
                          <span
                            key={i}
                            className="inline-flex items-center space-x-1.5 px-2 py-1 bg-[#E8F1FF] text-[#244A70] rounded-md text-[11px] font-medium"
                          >
                            <FileText className="w-3 h-3" />
                            <span className="truncate max-w-[150px]">{file.name}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setAttachedFiles((prev) => prev.filter((_, idx) => idx !== i))
                              }
                              className="text-[#6B778C] hover:text-[#FF5630]"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex items-end space-x-2">
                      <div className="flex-1 relative bg-[#F8FAFC] border border-[#DFE3E8] rounded-xl focus-within:border-focus focus-within:bg-white transition-all">
                        <textarea
                          rows={2}
                          placeholder="Type your message... (Enter to send, Shift + Enter for new line)"
                          value={messageText}
                          onChange={(e) => setMessageText(e.target.value)}
                          onKeyDown={handleKeyDown}
                          className="w-full p-2.5 text-xs bg-transparent focus:outline-none resize-none text-[#091E42] placeholder-[#6B778C]"
                        />

                        <div className="flex items-center justify-between px-2.5 pb-2">
                          <div className="flex items-center space-x-1">
                            <input
                              type="file"
                              ref={fileInputRef}
                              onChange={handleFileChange}
                              className="hidden"
                              multiple
                            />
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="p-1.5 text-[#6B778C] hover:text-link-hover hover:bg-[#EBECF0] rounded-md transition-colors cursor-pointer"
                              title="Attach files"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <span className="text-[10px] text-[#6B778C]">
                            Press Enter to send
                          </span>
                        </div>
                      </div>

                      <Button
                        type="submit"
                        variant="primary"
                        disabled={sending || (!messageText.trim() && attachedFiles.length === 0)}
                        className="h-10 px-4 text-xs shrink-0 flex items-center space-x-1.5"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send</span>
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#6B778C] space-y-2.5">
              <div className="w-12 h-12 rounded-xl bg-[#F4F6F8] border border-[#DFE3E8] flex items-center justify-center text-[#244A70]">
                <MessageSquare className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-sm text-[#091E42]">Select a conversation</h3>
              <p className="text-xs text-[#42526E] max-w-sm">
                Choose a conversation from the list or start a new channel with your assigned ALSM service team.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* New Conversation Modal */}
      {showNewModal && (
        <Modal
          isOpen={showNewModal}
          onClose={() => setShowNewModal(false)}
          title="New Conversation"
        >
          <form noValidate onSubmit={handleCreateConversation} className="space-y-4">
            {createError && (
              <div className="p-2.5 bg-[#FFEBE6] border border-[#FFBDAD] rounded-lg text-xs text-[#BF2600]">
                {createError}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-[#091E42] mb-1.5">
                Conversation Type <span className="text-rose-500">*</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-semibold">
                {(
                  [
                    { type: 'PROJECT', label: 'Project Discussions', icon: FolderGit2 },
                    { type: 'GENERAL', label: 'Contract & Billing', icon: Briefcase },
                    { type: 'SUPPORT', label: 'Technical Support', icon: HelpCircle },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = newForm.conversationType === item.type;
                  return (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() =>
                        setNewForm((prev) => ({
                          ...prev,
                          conversationType: item.type,
                          projectId: item.type === 'PROJECT' ? prev.projectId : '',
                        }))
                      }
                      className={`p-2.5 rounded-lg border text-left flex items-center space-x-2 cursor-pointer ${
                        active
                          ? 'border-[#244A70] bg-[#E8F1FF] text-[#244A70]'
                          : 'border-[#DFE3E8] bg-white text-[#42526E] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {newForm.conversationType === 'PROJECT' && (
              <div>
                <label className="block text-xs font-bold text-[#091E42] mb-1">
                  Related Project <span className="text-rose-500">*</span>
                </label>
                {projects.length === 0 ? (
                  <div className="p-3 bg-[#F8FAFC] border border-[#DFE3E8] rounded-lg text-xs text-[#42526E]">
                    No modernization project is assigned to your organization yet. Select{' '}
                    <strong>Contract &amp; Billing</strong> or <strong>Technical Support</strong> for account-level inquiries.
                  </div>
                ) : (
                  <NativeSelect
                    required
                    value={newForm.projectId}
                    onChange={(e) => setNewForm({ ...newForm, projectId: e.target.value })}
                    wrapperClassName="block w-full"
                    className="px-3 py-2 text-xs border border-[#DFE3E8] rounded-lg focus:outline-none focus:border-focus text-[#091E42] bg-white"
                  >
                    <option value="">Select a project...</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-[#091E42] mb-1">
                Subject <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Core Banking — AST Paragraph Mapping Review"
                value={newForm.title}
                onChange={(e) => setNewForm({ ...newForm, title: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-[#DFE3E8] rounded-lg focus:outline-none focus:border-focus text-[#091E42]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#091E42] mb-1">
                Message
              </label>
              <textarea
                rows={3}
                placeholder="Describe your inquiry or discussion points..."
                value={newForm.initialMessage}
                onChange={(e) => setNewForm({ ...newForm, initialMessage: e.target.value })}
                className="w-full p-2.5 text-xs border border-[#DFE3E8] rounded-lg focus:outline-none focus:border-focus text-[#091E42]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#091E42] mb-1">
                Attachments (Optional)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="file"
                  ref={newFileInputRef}
                  onChange={handleNewFileChange}
                  className="hidden"
                  multiple
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => newFileInputRef.current?.click()}
                  className="text-xs flex items-center space-x-1.5"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Attach Files</span>
                </Button>
                {newFiles.map((f, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center space-x-1 px-2 py-1 bg-[#E8F1FF] text-[#244A70] rounded text-[11px]"
                  >
                    <span className="truncate max-w-[140px]">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => setNewFiles((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <p className="text-[11px] text-[#6B778C] mt-1.5">
                Recipients are automatically routed to your assigned ALSM service team.
              </p>
            </div>

            <div className="flex justify-end space-x-2 pt-3 border-t border-[#E5EAF0]">
              <Button variant="secondary" onClick={() => setShowNewModal(false)} type="button">
                Cancel
              </Button>
              <Button
                variant="primary"
                type="submit"
                disabled={creating || (newForm.conversationType === 'PROJECT' && projects.length === 0)}
              >
                {creating ? 'Creating...' : 'Create Conversation'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
