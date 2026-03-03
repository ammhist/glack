-module(glack_permissions).

-include("glack.hrl").

-export([has/2]).

has(#user{is_admin = 1}, _Permission) ->
    true;
has(#user{id = UserId}, Permission) ->
    case glack_db_role:get_permissions_for_user(UserId) of
        {ok, Perms} -> lists:member(Permission, Perms);
        _ -> false
    end.
