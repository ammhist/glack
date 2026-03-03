-module(glack_emoji_upload_handler).

-include("glack.hrl").

-export([init/2]).

init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Req),
    {ok, Req2, State}.

%% POST /api/upload/emoji - Multipart file upload
handle(<<"POST">>, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, User} ->
            try
                upload_emoji(Req, User)
            catch
                throw:{error, Msg, Req3} ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, Msg, Req3);
                _:_ ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Upload failed">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).

%% Internal

upload_emoji(Req, User) ->
    {FileData, Filename, Name, ReqFinal} = read_multipart(Req, undefined, undefined, undefined),
    case {FileData, Filename, Name} of
        {undefined, _, _} ->
            throw({error, <<"Missing emoji file">>, ReqFinal});
        {_, _, undefined} ->
            throw({error, <<"Missing emoji name">>, ReqFinal});
        _ ->
            ok
    end,
    %% Validate size (256KB max)
    case byte_size(FileData) > 262144 of
        true -> throw({error, <<"File too large (max 256KB)">>, ReqFinal});
        false -> ok
    end,
    %% Save file
    Id = glack_uuid:generate(),
    Ext = filename:extension(binary_to_list(Filename)),
    SaveName = <<Id/binary, (list_to_binary(Ext))/binary>>,
    SaveDir = "./data/uploads/emoji",
    filelib:ensure_dir(SaveDir ++ "/"),
    ok = file:write_file(SaveDir ++ "/" ++ binary_to_list(SaveName), FileData),
    ImageUrl = <<"/uploads/emoji/", SaveName/binary>>,
    case glack_db_emoji:create(Name, ImageUrl, User#user.id) of
        {ok, Emoji} ->
            EmojiMap = glack_db_emoji:to_map(Emoji),
            glack_presence_server:broadcast(#{type => emoji_create, emoji => EmojiMap}),
            glack_json:reply(201, #{emoji => EmojiMap}, ReqFinal);
        {error, _} ->
            glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Failed to create emoji">>, ReqFinal)
    end.

read_multipart(Req, FileData, Filename, Name) ->
    case cowboy_req:read_part(Req) of
        {ok, Headers, Req2} ->
            case cow_multipart:form_data(Headers) of
                {file, <<"emoji">>, Fname, _ContentType} ->
                    {ok, Body, Req3} = cowboy_req:read_part_body(Req2, #{length => 262144}),
                    read_multipart(Req3, Body, Fname, Name);
                {data, <<"name">>} ->
                    {ok, Body, Req3} = cowboy_req:read_part_body(Req2),
                    read_multipart(Req3, FileData, Filename, string:trim(Body));
                _ ->
                    {ok, _Body, Req3} = cowboy_req:read_part_body(Req2),
                    read_multipart(Req3, FileData, Filename, Name)
            end;
        {done, Req2} ->
            {FileData, Filename, Name, Req2}
    end.
