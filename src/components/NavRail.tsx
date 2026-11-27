import React from 'react';
import { CircleDot, MessageSquare, Phone, Radio, Users } from 'lucide-react';
import type { ActiveNavSection } from '../types';
import { ConogramLogo } from './ConogramLogo';

interface NavRailProps {
  activeNav: ActiveNavSection;
  onSelectNav: (nav: ActiveNavSection) => void;
  unreadChatsCount: number;
  unreadGroupsCount: number;
  unreadChannelsCount: number;
  unviewedStoriesCount: number;
  missedCallsCount: number;
  variant: 'desktop' | 'mobile';
}

export function NavRail({
  activeNav,
  onSelectNav,
  unreadChatsCount,
  unreadGroupsCount,
  unreadChannelsCount,
  unviewedStoriesCount,
  missedCallsCount,
  variant,
}: NavRailProps) {
  const items: {
    id: ActiveNavSection;
    label: string;
    icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
    badgeCount: number;
    dotOnly?: boolean;
  }[] = [
    {
      id: 'chats',
      label: 'Chats',
      icon: MessageSquare,
      badgeCount: unreadChatsCount,
    },
    {
      id: 'groups',
      label: 'Groups',
      icon: Users,
      badgeCount: unreadGroupsCount,
    },
    {
      id: 'story',
      label: 'Story',
      icon: CircleDot,
      badgeCount: unviewedStoriesCount,
      dotOnly: unviewedStoriesCount > 0,
    },
    {
      id: 'channels',
      label: 'Channels',
      icon: Radio,
      badgeCount: unreadChannelsCount,
    },
    {
      id: 'calls',
      label: 'Calls',
      icon: Phone,
      badgeCount: missedCallsCount,
    },
  ];

  if (variant === 'desktop') {
    return (
      <nav
        aria-label="Primary navigation"
        className="hidden md:flex w-[72px] shrink-0 h-full bg-[#202C33] border-r border-[#2A3942] flex-col items-center py-3.5 gap-2 select-none"
      >
        <div className="mb-2 flex items-center justify-center" title="Conogram">
          <ConogramLogo size={32} />
        </div>

        <div className="flex-1 w-full flex flex-col items-center gap-1.5 px-2 pt-1">
          {items.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectNav(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative w-full py-2.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#00A884]/20 text-[#00A884]'
                    : 'text-[#AEBAC1] hover:bg-[#2A3942]/70 hover:text-[#E9EDEF]'
                }`}
              >
                <div className="relative flex items-center justify-center">
                  <Icon size={20} strokeWidth={isActive ? 2.3 : 1.9} />
                  {item.badgeCount > 0 && !item.dotOnly && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#00A884] text-[#111B21] text-[10px] font-bold tabular-nums flex items-center justify-center leading-none">
                      {item.badgeCount > 99 ? '99+' : item.badgeCount}
                    </span>
                  )}
                  {item.dotOnly && (
                    <span className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-[#00A884] ring-2 ring-[#202C33]" />
                  )}
                </div>
                <span className="text-[11px] font-medium whitespace-nowrap leading-none">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden h-[64px] w-full bg-[#202C33] border-t border-[#2A3942] grid grid-cols-5 items-center px-1 shrink-0 select-none z-20"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = activeNav === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectNav(item.id)}
            aria-current={isActive ? 'page' : undefined}
            className="min-h-[44px] flex flex-col items-center justify-center gap-1 cursor-pointer group"
          >
            <div
              className={`relative px-4 py-1 rounded-full flex items-center justify-center transition-colors ${
                isActive
                  ? 'bg-[#00A884]/25 text-[#00A884]'
                  : 'text-[#AEBAC1] group-hover:text-[#E9EDEF]'
              }`}
            >
              <Icon size={20} strokeWidth={isActive ? 2.3 : 1.9} />
              {item.badgeCount > 0 && !item.dotOnly && (
                <span className="absolute -top-1 right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#00A884] text-[#111B21] text-[10px] font-bold tabular-nums flex items-center justify-center leading-none">
                  {item.badgeCount > 99 ? '99+' : item.badgeCount}
                </span>
              )}
              {item.dotOnly && (
                <span className="absolute top-0.5 right-2.5 w-2.5 h-2.5 rounded-full bg-[#00A884] ring-2 ring-[#202C33]" />
              )}
            </div>
            <span
              className={`text-[11px] font-medium whitespace-nowrap leading-none ${
                isActive ? 'text-[#E9EDEF] font-semibold' : 'text-[#8696A0]'
              }`}
            >
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
