import { useState } from 'react';
import { useRouter } from 'next/router';
import { useAuth } from '../contexts/AuthContext';
import {
  Avatar,
  Box,
  Button,
  Divider,
  IconButton,
  ListItemIcon,
  Menu,
  MenuItem,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  Person as PersonIcon,
  AdminPanelSettings as AdminIcon,
  Logout as LogoutIcon,
  Settings as SettingsIcon,
} from '@mui/icons-material';

type UserMenuProps = {
  showInlineLabel?: boolean;
};

export default function UserMenu({ showInlineLabel = false }: UserMenuProps) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const open = Boolean(anchorEl);
  const isAdmin = !!user && String(user.tipo).toUpperCase() === 'ADMIN';

  if (!user) return null;

  const handleClick = (event: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handleClose = () => {
    setAnchorEl(null);
  };

  const handleLogout = async () => {
    handleClose();
    await logout();
    router.push('/login');
  };

  const handleProfile = () => {
    handleClose();
    router.push('/perfil');
  };

  const handleAdmin = () => {
    handleClose();
    router.push('/admin');
  };

  return (
    <Box sx={{ display: 'flex', alignItems: 'center' }}>
      {showInlineLabel && (
        <Box sx={{ display: { xs: 'none', sm: 'flex' }, flexDirection: 'column', alignItems: 'flex-end' }}>
          <button type="button" onClick={handleProfile} aria-label="Abrir configurações do perfil" style={{ cursor: 'pointer', background: 'none', border: 0, padding: 0 }}>
            <Typography variant="caption" sx={{ fontWeight: 600, color: 'text.primary', lineHeight: 1 }}>
              {user.nome}
            </Typography>
          </button>
          <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1 }}>
            {user.tipo}
          </Typography>
        </Box>
      )}
      <Tooltip title={`${user.nome} (${user.tipo})`}>
        <IconButton
          onClick={handleClick}
          size="small"
          sx={{ ml: showInlineLabel ? 1.5 : 2 }}
          aria-controls={open ? 'account-menu' : undefined}
          aria-haspopup="true"
          aria-expanded={open ? 'true' : undefined}
        >
          <Avatar 
            sx={{ width: 32, height: 32, bgcolor: 'primary.main', border: '2px solid white' }} 
            src={user.foto || undefined}
          >
            {!user.foto && (user.nome?.charAt(0).toUpperCase() || <PersonIcon />)}
          </Avatar>
        </IconButton>
      </Tooltip>
      <Menu
        anchorEl={anchorEl}
        id="account-menu"
        open={open}
        onClose={handleClose}
        PaperProps={{
          elevation: 0,
          sx: {
            overflow: 'visible',
            filter: 'drop-shadow(0px 2px 8px rgba(0,0,0,0.32))',
            mt: 1.5,
            '& .MuiAvatar-root': {
              width: 32,
              height: 32,
              ml: -0.5,
              mr: 1,
            },
            '&:before': {
              content: '""',
              display: 'block',
              position: 'absolute',
              top: 0,
              right: 14,
              width: 10,
              height: 10,
              bgcolor: 'background.paper',
              transform: 'translateY(-50%) rotate(45deg)',
              zIndex: 0,
            },
          },
        }}
        transformOrigin={{ horizontal: 'right', vertical: 'top' }}
        anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
      >
        <MenuItem onClick={handleProfile}>
          <Avatar src={user.foto || undefined} />
          <Box>
            <Typography variant="subtitle2">{user.nome}</Typography>
            <Typography variant="caption" color="text.secondary">
              {user.email}
            </Typography>
          </Box>
        </MenuItem>
        <Divider />
        
        {isAdmin && (
          <MenuItem onClick={handleAdmin}>
            <ListItemIcon>
              <AdminIcon fontSize="small" />
            </ListItemIcon>
            Painel Admin
          </MenuItem>
        )}
        
        <MenuItem onClick={handleProfile}>
          <ListItemIcon>
            <SettingsIcon fontSize="small" />
          </ListItemIcon>
          Configurações
        </MenuItem>
        
        <MenuItem onClick={handleLogout}>
          <ListItemIcon>
            <LogoutIcon fontSize="small" />
          </ListItemIcon>
          Sair
        </MenuItem>
      </Menu>
    </Box>
  );
}
